import { auditRecord } from "@/server/audit";
import { getSettings } from "@/server/config-store";
import { importerSauvegarde } from "@/server/db-restore";
import { flash } from "@/server/flash";
import { reponseApi, requireAdminApi } from "@/server/guards";
import { json, verifierCsrf } from "@/server/http";

/**
 * POST /envoi/preferences/import-sauvegarde : reçoit un fichier .dump (corps brut,
 * application/octet-stream, jeton dans l'en-tête X-CSRFToken), le vérifie et le range
 * avec les sauvegardes. Réponse JSON ; le message de réussite part aussi en flash
 * pour la page rechargée.
 *
 * Appelée À CETTE ADRESSE (et non /preferences/…) et exclue du middleware
 * (src/proxy.ts) : Next.js tronque à 10 Mo le corps d'une requête qui le traverse,
 * et une sauvegarde pèse des centaines de Mo. D'où les contrôles faits ici même.
 */
export async function POST(req: Request) {
  return reponseApi(async () => {
    const user = await requireAdminApi();
    if (!(await verifierCsrf(req))) {
      return json({ error: "Jeton CSRF invalide ou expiré. Rechargez la page et réessayez." }, 400);
    }
    if (!req.body) return json({ error: "Aucun fichier reçu." }, 400);
    const origine = decodeURIComponent(req.headers.get("x-nom-fichier") ?? "");
    try {
      const nom = await importerSauvegarde(await getSettings(), req.body);
      await auditRecord(
        "import sauvegarde base",
        `${origine || "?"} → ${nom}`,
        "base",
        user.username,
      );
      await flash(`Sauvegarde importée et vérifiée : ${nom}. Elle peut être restaurée.`, "success");
      return json({ ok: true, name: nom });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
}
