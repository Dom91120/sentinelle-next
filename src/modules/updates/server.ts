/** Mises à jour (port de app/updates.py). */

import type { Statut } from "@/lib/constantes";
import { champ, champOuNull, coche, parseDate } from "@/lib/forms-util";
import { aujourdhui, dateCourte } from "@/lib/libelles";
import { nouvelleVersionDisponible, updateEffectiveStatus } from "@/lib/statuts";
import { utilisateursInternes } from "@/modules/users/server";
import { auditRecord } from "@/server/audit";
import { prisma } from "@/server/db";

export const STATUS_CHOICES: [string, string][] = [
  ["up_to_date", "À jour"],
  ["update_available", "Mise à jour disponible"],
  ["critical", "Critique / sécurité"],
];
export const TYPE_CHOICES: [string, string][] = [
  ["application", "Application"],
  ["system", "Matériel"],
];
/** Qui a réalisé la mise à jour : une personne (annuaire), un fournisseur (inventaire) ou autre (saisie libre). */
export const UPDATER_CHOICES: [string, string][] = [
  ["interne", "Interne"],
  ["prestataire", "Prestataire"],
  ["autre", "Autre"],
];
export const STATUS_LABELS: Record<string, string> = Object.fromEntries(STATUS_CHOICES);
export const TYPE_LABELS: Record<string, string> = Object.fromEntries(TYPE_CHOICES);
export const UPDATER_LABELS: Record<string, string> = Object.fromEntries(UPDATER_CHOICES);
const VALID_TYPE = new Set(TYPE_CHOICES.map(([v]) => v));
const VALID_UPDATER = new Set(UPDATER_CHOICES.map(([v]) => v));

export function cleanType(value: unknown): string {
  return typeof value === "string" && VALID_TYPE.has(value) ? value : "application";
}

export function cleanUpdater(value: unknown): string {
  return typeof value === "string" && VALID_UPDATER.has(value) ? value : "interne";
}

export type AssetType = "application" | "system";
export type Asset = {
  id: number;
  name: string;
  assetType: AssetType;
  /** Système d'exploitation (matériel) : Windows / Linux ouvre « MAJ OS » et « Patch sécurité ». */
  os?: string | null;
  /** Le référent technique (compte Sentinelle) : « réalisé par » proposé par défaut. */
  referentId?: string | null;
  /** La dernière version connue (dernière MAJ de la fiche) : « Version actuelle » proposée. */
  version?: string | null;
};

/** Un serveur Windows ou Linux (d'après le libellé de son OS). */
export function estOsServeur(os: string | null | undefined): boolean {
  return /windows|linux|debian|ubuntu|red ?hat|rhel|centos|rocky|alma|suse/i.test(os ?? "");
}

/** Le nom proposé pour une mise à jour : « <application ou matériel> <version> ». */
export function nomAutomatique(fiche: string, version: string | null | undefined): string {
  return [fiche.trim(), (version ?? "").trim()].filter(Boolean).join(" ");
}

/** La valeur du sélecteur « Matériel / Application » pour une fiche. */
export function cibleValeur(assetType: AssetType, id: number): string {
  return `${assetType}:${id}`;
}

/** Les fiches proposées par le sélecteur : logiciels métiers (application) et équipements (système). */
export async function activeAssets(): Promise<Asset[]> {
  const [apps, systems, comptes, majs] = await Promise.all([
    prisma.software.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        version: true,
        techResponsible: true,
        techResponsibleEmail: true,
      },
    }),
    prisma.equipment.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, os: true, osVersion: true, techReferentId: true },
    }),
    prisma.user.findMany({ select: { id: true, email: true, name: true, username: true } }),
    // La plus récente mise à jour de chaque fiche (la date de MAJ, sinon l'ordre de saisie).
    prisma.systemUpdate.findMany({
      where: { isActive: true },
      orderBy: [{ lastUpdate: { sort: "desc", nulls: "last" } }, { id: "desc" }],
      select: { softwareId: true, equipmentId: true, currentVersion: true, latestVersion: true },
    }),
  ]);
  // « Version actuelle » proposée pour une nouvelle mise à jour : la « dernière version » de
  // la mise à jour la plus récente de la fiche (sa version actuelle à défaut).
  const versionPar = new Map<string, string>();
  for (const m of majs) {
    const cle = m.softwareId ? `application:${m.softwareId}` : `system:${m.equipmentId}`;
    const v = (m.latestVersion || m.currentVersion || "").trim();
    if ((m.softwareId || m.equipmentId) && v && !versionPar.has(cle)) versionPar.set(cle, v);
  }
  // Le responsable technique d'un logiciel est un texte (nom, courriel) : on le rapproche
  // d'un compte Sentinelle par le courriel, sinon par le nom ou l'identifiant.
  const bas = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const referentLogiciel = (s: (typeof apps)[number]): string | null =>
    comptes.find(
      (u) =>
        (s.techResponsibleEmail && bas(u.email) === bas(s.techResponsibleEmail)) ||
        (s.techResponsible &&
          (bas(u.name) === bas(s.techResponsible) || bas(u.username) === bas(s.techResponsible))),
    )?.id ?? null;
  return [
    ...apps.map((s) => ({
      id: s.id,
      name: s.name,
      assetType: "application" as const,
      referentId: referentLogiciel(s),
      // Sans mise à jour connue : la version portée par la fiche logiciel.
      version: versionPar.get(`application:${s.id}`) ?? s.version ?? null,
    })),
    ...systems.map((e) => ({
      id: e.id,
      name: e.name,
      assetType: "system" as const,
      os: [e.os, e.osVersion].filter(Boolean).join(" ") || null,
      referentId: e.techReferentId,
      version: versionPar.get(`system:${e.id}`) ?? null,
    })),
  ];
}

export type Prestataire = { id: number; name: string };

export async function formContext() {
  const [assets, prestataires, utilisateurs] = await Promise.all([
    activeAssets(),
    prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    utilisateursInternes(),
  ]);
  return { assets, prestataires, utilisateurs };
}

export type FormContext = Awaited<ReturnType<typeof formContext>>;

/**
 * (software_id, equipment_id) d'après le sélecteur « Matériel / Application » (`application:<id>`
 * ou `system:<id>`). Le nom de la mise à jour n'est qu'un libellé : il ne relie rien. Une valeur
 * absente, mal formée ou qui ne désigne aucune fiche ne pose aucun lien.
 */
export async function cible(
  cibleForm: FormDataEntryValue | null,
): Promise<[number | null, number | null]> {
  const m = typeof cibleForm === "string" ? /^(application|system):(\d+)$/.exec(cibleForm) : null;
  if (!m) return [null, null];
  const id = Number.parseInt(m[2], 10);
  if (!Number.isInteger(id) || id <= 0) return [null, null];
  if (m[1] === "application") {
    const s = await prisma.software.findUnique({ where: { id }, select: { id: true } });
    return [s ? id : null, null];
  }
  const e = await prisma.equipment.findUnique({ where: { id }, select: { id: true } });
  return [null, e ? id : null];
}

/** Les champs d'une mise à jour depuis le formulaire (nom validé à part). */
export async function depuisFormulaire(f: FormData, name: string) {
  const [softwareId, equipmentId] = await cible(f.get("target"));
  const currentVersion = champOuNull(f, "current_version");
  const latestVersion = champOuNull(f, "latest_version");
  const systemType = cleanType(f.get("system_type"));
  const updaterType = cleanUpdater(f.get("updater_type"));
  // Interne : un compte Sentinelle, dont le nom est recopié dans updatedBy (listes, historique).
  // « legacy » garde le nom saisi autrefois en texte libre (annuaire), sans compte rattaché.
  let updatedById: string | null = null;
  let updatedBy = champOuNull(f, "updated_by");
  if (updaterType === "interne") {
    const choix = champOuNull(f, "updated_by_id");
    if (choix === "legacy") updatedBy = champOuNull(f, "updated_by_legacy");
    else {
      const compte = choix
        ? await prisma.user.findUnique({
            where: { id: choix },
            select: { id: true, name: true, username: true },
          })
        : null;
      updatedById = compte?.id ?? null;
      updatedBy = compte ? compte.name.trim() || compte.username : null;
    }
  }
  // MAJ OS / patch de sécurité : seulement pour un matériel. Leur « date de passage » vaut
  // date de mise à jour quand « Date MAJ » n'est pas saisie (à la création, notamment).
  const materiel = systemType === "system";
  const osUpdates = materiel && coche(f, "os_updates");
  const securityPatch = materiel && coche(f, "security_patch");
  const lastUpdate =
    parseDate(f.get("last_update")) ??
    (osUpdates || securityPatch ? parseDate(f.get("os_date")) : null);
  return {
    name,
    systemType,
    currentVersion,
    latestVersion,
    status: statutEnregistre(coche(f, "critical"), currentVersion, latestVersion),
    lastUpdate,
    updaterType,
    updatedBy,
    updatedById,
    osUpdates,
    securityPatch,
    description: typeof f.get("description") === "string" ? (f.get("description") as string) : null,
    softwareId,
    equipmentId,
  };
}

/** Le nom saisi ; vide, il se déduit de la fiche choisie et de la version. */
export async function nomDe(f: FormData): Promise<string> {
  const saisi = champ(f, "name");
  if (saisi) return saisi;
  const [softwareId, equipmentId] = await cible(f.get("target"));
  const fiche = softwareId
    ? await prisma.software.findUnique({ where: { id: softwareId }, select: { name: true } })
    : equipmentId
      ? await prisma.equipment.findUnique({ where: { id: equipmentId }, select: { name: true } })
      : null;
  if (!fiche) return "";
  return nomAutomatique(
    fiche.name,
    champOuNull(f, "latest_version") ?? champOuNull(f, "current_version"),
  );
}

/** Les serveurs en plus du premier (création d'une MAJ matériel) : une mise à jour chacun. */
export async function serveursEnPlus(f: FormData, dejaChoisi: number | null): Promise<number[]> {
  const ids = [
    ...new Set(
      f
        .getAll("autres_serveurs")
        .map((v) => Number.parseInt(String(v), 10))
        .filter((n) => Number.isInteger(n) && n > 0 && n !== dejaChoisi),
    ),
  ];
  if (!ids.length) return [];
  const trouves = await prisma.equipment.findMany({
    where: { id: { in: ids }, isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return trouves.map((e) => e.id);
}

/** Une MAJ OS passée (case cochée, date connue) avance la date « MAJ OS » du serveur. */
export async function reporterMajOs(
  equipmentId: number | null,
  osUpdates: boolean,
  date: Date | null,
): Promise<void> {
  if (!equipmentId || !osUpdates || !date) return;
  const e = await prisma.equipment.findUnique({
    where: { id: equipmentId },
    select: { osLastUpdate: true },
  });
  if (e && (!e.osLastUpdate || e.osLastUpdate.getTime() < date.getTime()))
    await prisma.equipment.update({ where: { id: equipmentId }, data: { osLastUpdate: date } });
}

/** Ce qu'écrit « Marquer à jour » : la version actuelle rejoint la dernière disponible (ou
 * reste telle quelle si aucune n'est saisie) et, quand la mise à jour est rattachée à un
 * logiciel, sa fiche reçoit la même version. Une version vide n'écrase rien. */
export function marquage(update: {
  currentVersion: string | null;
  latestVersion: string | null;
  softwareId: number | null;
}): { currentVersion: string | null; logiciel: { id: number; version: string } | null } {
  const currentVersion = update.latestVersion ? update.latestVersion : update.currentVersion;
  const logiciel =
    update.softwareId && currentVersion ? { id: update.softwareId, version: currentVersion } : null;
  return { currentVersion, logiciel };
}

/** Le statut enregistré depuis le formulaire : la case « Critique / sécurité » vaut `critical` ;
 * sinon il se déduit des versions, comme à l'affichage, pour que la base dise la même chose que
 * l'écran (« disponible » quand une dernière version différente est connue, « à jour » sinon). */
export function statutEnregistre(
  critique: boolean,
  currentVersion: string | null,
  latestVersion: string | null,
): string {
  if (critique) return "critical";
  return updateEffectiveStatus({ status: "up_to_date", currentVersion, latestVersion });
}

export type BadgeStatut = { cle: string; libelle: string; couleur: Statut };

/** Le badge de version d'une fiche, liste et en-tête : « Mise à jour disponible » (orange) dès
 * qu'une nouvelle version est connue, « À jour » (vert) sinon. La criticité est un état à part,
 * signalé par le point rouge devant le nom, jamais par ce badge. */
export function badgeVersion(update: {
  status: string | null;
  currentVersion: string | null;
  latestVersion: string | null;
}): BadgeStatut {
  const disponible =
    update.status === "update_available" ||
    nouvelleVersionDisponible(update.currentVersion, update.latestVersion);
  return disponible
    ? { cle: "update_available", libelle: STATUS_LABELS.update_available, couleur: "warning" }
    : { cle: "up_to_date", libelle: STATUS_LABELS.up_to_date, couleur: "success" };
}

/** Les filtres de la liste auxquels une fiche appartient : « Critique » si elle l'est, et le filtre de
 * son badge de version (« Mise à jour disponible » ou « À jour »), les deux états étant indépendants. */
export function filtresLigne(update: {
  status: string | null;
  currentVersion: string | null;
  latestVersion: string | null;
}): string {
  const cles = update.status === "critical" ? ["danger"] : [];
  cles.push(badgeVersion(update).couleur);
  return cles.join(" ");
}

/** Données d'un enregistrement sans marquage : « Date MAJ » laissée vide conserve la date mémorisée. */
export function donneesSimples<T extends { lastUpdate: Date | null }>(
  saisie: T,
): Omit<T, "lastUpdate"> | T {
  if (saisie.lastUpdate) return saisie;
  const { lastUpdate: _vide, ...reste } = saisie;
  return reste;
}

/** La ligne d'historique d'un marquage : « Mis à jour de la version X en version Y le date », la
 * version de départ (celle qu'affichait « Version actuelle ») et la date seulement si connues. */
export function commentaireMarquage(
  depuis: string | null,
  vers: string | null,
  date: Date | null,
): string {
  const avant = (depuis ?? "").trim();
  const apres = (vers ?? "").trim();
  let texte = "Mis à jour";
  if (avant !== "" && avant !== apres) texte += ` de la version ${avant}`;
  texte += ` en version ${apres || "?"}`;
  if (date) texte += ` le ${dateCourte(date)}`;
  return texte;
}

/** Enregistre la fiche telle que saisie. Si « Mise à jour effectuée » est actif, la marque dans le
 * même mouvement : la version actuelle rejoint la dernière disponible, le statut passe à « À jour »,
 * « Date MAJ » fait foi (aujourd'hui si vide), une ligne d'historique est écrite et la fiche
 * Logiciel liée reçoit la version. Tout ou rien. */
export async function enregistrerSaisie(
  id: number,
  saisie: Awaited<ReturnType<typeof depuisFormulaire>>,
  effectuee: boolean,
  username: string,
): Promise<void> {
  if (!effectuee) {
    await prisma.systemUpdate.update({ where: { id }, data: donneesSimples(saisie) });
    return;
  }
  const { currentVersion, logiciel } = marquage(saisie);
  const lastUpdate = saisie.lastUpdate ?? aujourdhui();
  const comment = commentaireMarquage(saisie.currentVersion, currentVersion, saisie.lastUpdate);
  await prisma.$transaction([
    prisma.systemUpdate.update({
      where: { id },
      data: { ...saisie, currentVersion, status: "up_to_date", lastUpdate },
    }),
    prisma.updateHistory.create({
      data: { updateId: id, action: "updated", comment, performedBy: username },
    }),
    ...(logiciel
      ? [
          prisma.software.update({
            where: { id: logiciel.id },
            data: { version: logiciel.version },
          }),
        ]
      : []),
  ]);
  if (logiciel) {
    const s = await prisma.software.findUnique({
      where: { id: logiciel.id },
      select: { name: true },
    });
    if (s) await auditRecord("modification logiciel", s.name, "inventory", username);
  }
}
