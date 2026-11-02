/**
 * Import et restauration d'une sauvegarde de la base (dump `pg_dump --format=custom`).
 *
 * - Import : le fichier envoyé depuis Préférences est écrit dans le dossier des
 *   sauvegardes sous un nom provisoire, LU EN ENTIER par pg_restore (un dump tronqué
 *   ou qui n'en est pas un est refusé ici, avant de toucher la base), puis renommé
 *   en sauvegarde ordinaire : il apparaît dans la liste, prêt à restaurer.
 * - Restauration : copie de sécurité de la base actuelle, puis `pg_restore --clean
 *   --single-transaction` : tout ou rien, une erreur au milieu annule l'ensemble et
 *   la base reste telle qu'avant. Puis `prisma migrate deploy` amène une sauvegarde
 *   d'une version antérieure au schéma courant. Le tout tourne en tâche de fond (de
 *   longues minutes avec les pièces jointes) ; Préférences en affiche l'état.
 *
 * pg_restore se règle par PG_RESTORE_BIN (défaut : celui du PATH, paquet
 * postgresql-client), qui peut être une commande avec ses arguments
 * (« docker exec -i sentinelle-pg pg_restore ») : le fichier passe toujours par
 * l'entrée standard, d'où le `-i`. L'URL est celle de la sauvegarde (PG_DUMP_URL,
 * repli DATABASE_URL).
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { auditRecord } from "@/server/audit";
import type { AppSettings } from "@/server/config-store";
import { backupDatabase, backupDir, backupPath, nouveauNom } from "@/server/db-backup";

/** Taille maximale d'un fichier importé : au-delà, c'est une erreur de fichier. */
const IMPORT_MAX_OCTETS = 5 * 1024 * 1024 * 1024;

export type EtatRestauration = {
  etat: "en_cours" | "reussie" | "echouee";
  fichier: string;
  par: string;
  debut: Date;
  fin?: Date;
  /** Étape en cours, ou cause de l'échec. */
  message: string;
  /** La copie de la base d'avant la restauration. */
  securite?: string;
  /** pg_restore a abouti : un échec ensuite (migrations) laisse la base remplacée. */
  baseRemplacee?: boolean;
};

// Sur globalThis : la page (Préférences) et la route qui lance la restauration ne
// partagent pas toujours la même instance du module.
const partage = globalThis as unknown as { __sentinelleRestauration?: EtatRestauration };

export function etatRestauration(): EtatRestauration | null {
  return partage.__sentinelleRestauration ?? null;
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** La ligne utile de la sortie d'erreur de pg_restore : la première erreur, sinon la dernière ligne. */
function ligneErreur(sortie: string): string {
  const lignes = sortie.trim().split("\n");
  return (lignes.find((l) => l.includes("error:")) ?? lignes.at(-1) ?? "").trim();
}

/** Lance pg_restore avec `args`, le fichier `source` sur son entrée standard. */
function pgRestore(source: string, args: string[]): Promise<void> {
  const [bin, ...prefixe] = (process.env.PG_RESTORE_BIN || "pg_restore")
    .split(/\s+/)
    .filter(Boolean);
  return new Promise<void>((resolve, reject) => {
    const proc = spawn(bin, [...prefixe, ...args], {
      stdio: ["pipe", "ignore", "pipe"],
      windowsHide: true,
    });
    let erreur = "";
    proc.on("error", (e) =>
      reject(new Error(`pg_restore introuvable ou injoignable (${bin}) : ${e.message}`)),
    );
    proc.stderr.on("data", (d) => {
      erreur += String(d);
    });
    // pg_restore qui s'arrête en route ferme son entrée : son code de sortie dit l'erreur.
    proc.stdin.on("error", () => {});
    const entree = createReadStream(source);
    entree.on("error", (e) => {
      proc.kill();
      reject(e);
    });
    entree.pipe(proc.stdin);
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(ligneErreur(erreur) || `pg_restore a échoué (code ${code})`));
    });
  });
}

/**
 * Vérifie qu'un fichier est une sauvegarde complète et lisible : signature du format
 * custom, puis lecture intégrale par pg_restore (sortie SQL jetée). Un dump tronqué
 * échoue ici (« could not read from input file: end of file »).
 */
export async function verifierSauvegarde(chemin: string): Promise<void> {
  const fichier = await fs.open(chemin, "r");
  const entete = Buffer.alloc(5);
  try {
    await fichier.read(entete, 0, 5, 0);
  } finally {
    await fichier.close();
  }
  if (entete.toString("latin1") !== "PGDMP") {
    throw new Error(
      "Ce fichier n'est pas une sauvegarde de la base (fichier .dump produit par Sentinelle ou pg_dump --format=custom).",
    );
  }
  try {
    await pgRestore(chemin, ["--file=-"]);
  } catch (e) {
    throw new Error(`Sauvegarde incomplète ou endommagée : ${msg(e)}`);
  }
}

/**
 * Écrit le flux reçu dans le dossier des sauvegardes, le vérifie, et le range sous un
 * nom de sauvegarde ordinaire. Retourne ce nom. Rien n'est gardé si la vérification échoue.
 */
export async function importerSauvegarde(
  cfg: AppSettings,
  corps: WebReadableStream<Uint8Array> | ReadableStream<Uint8Array>,
): Promise<string> {
  const directory = backupDir(cfg);
  await fs.mkdir(directory, { recursive: true });
  // Point en tête : hors de la liste des sauvegardes tant qu'il n'est pas vérifié.
  const provisoire = path.join(directory, `.import-${randomUUID()}.part`);
  let octets = 0;
  const plafond = new Transform({
    transform(morceau: Buffer, _enc, suite) {
      octets += morceau.length;
      if (octets > IMPORT_MAX_OCTETS) suite(new Error("Fichier trop volumineux (5 Go au plus)."));
      else suite(null, morceau);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(corps as WebReadableStream<Uint8Array>),
      plafond,
      createWriteStream(provisoire),
    );
    if (octets === 0) throw new Error("Aucun fichier reçu.");
    await verifierSauvegarde(provisoire);
    const nom = nouveauNom();
    await fs.rename(provisoire, path.join(directory, nom));
    return nom;
  } finally {
    await fs.rm(provisoire, { force: true });
  }
}

/** `prisma migrate deploy` : le schéma d'une sauvegarde plus ancienne rejoint le courant. */
function appliquerMigrations(): Promise<void> {
  const windows = process.platform === "win32";
  const prisma = path.join(
    process.cwd(),
    "node_modules",
    ".bin",
    windows ? "prisma.CMD" : "prisma",
  );
  return new Promise<void>((resolve, reject) => {
    const proc = spawn(prisma, ["migrate", "deploy"], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      // Un .CMD ne se lance que par l'interpréteur de commandes.
      shell: windows,
    });
    let sortie = "";
    proc.stdout.on("data", (d) => {
      sortie += String(d);
    });
    proc.stderr.on("data", (d) => {
      sortie += String(d);
    });
    proc.on("error", (e) => reject(new Error(`prisma introuvable : ${e.message}`)));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`migrations : ${sortie.trim().split("\n").at(-1) ?? `code ${code}`}`));
    });
  });
}

/**
 * Lance la restauration de la sauvegarde `name` en tâche de fond. Lève tout de suite
 * si une restauration tourne déjà ou si la sauvegarde n'existe pas ; la suite se lit
 * dans `etatRestauration()`.
 */
export async function lancerRestauration(
  cfg: AppSettings,
  name: string,
  username: string,
): Promise<void> {
  if (etatRestauration()?.etat === "en_cours") {
    throw new Error("Une restauration est déjà en cours.");
  }
  const chemin = backupPath(cfg, name);
  if (!chemin) throw new Error("Nom de sauvegarde invalide");
  try {
    await fs.access(chemin);
  } catch {
    throw new Error("Sauvegarde introuvable");
  }
  const url = process.env.PG_DUMP_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL absent : impossible de restaurer la base.");

  const etat: EtatRestauration = {
    etat: "en_cours",
    fichier: name,
    par: username,
    debut: new Date(),
    message: "Vérification de la sauvegarde…",
  };
  partage.__sentinelleRestauration = etat;

  void (async () => {
    try {
      await verifierSauvegarde(chemin);
      etat.message = "Copie de sécurité de la base actuelle…";
      etat.securite = path.basename(await backupDatabase(cfg, { rotation: false }));
      etat.message = "Restauration en cours…";
      await pgRestore(chemin, [
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-privileges",
        "--single-transaction",
        "--exit-on-error",
        "--dbname",
        url,
      ]);
      etat.baseRemplacee = true;
      etat.message = "Mise à jour du schéma…";
      await appliquerMigrations();
      etat.etat = "reussie";
      etat.message = "";
      // Écrit dans la base restaurée : le journal d'actions en garde la trace.
      await auditRecord(
        "restauration base",
        `${name} (copie de sécurité : ${etat.securite})`,
        "base",
        username,
      ).catch(() => {});
    } catch (e) {
      etat.etat = "echouee";
      etat.message = msg(e);
      console.error("[restauration] échec :", e);
    } finally {
      etat.fin = new Date();
    }
  })();
}
