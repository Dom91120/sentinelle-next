import {
  depuisFormulaire,
  nomAutomatique,
  nomDe,
  reporterMajOs,
  serveursEnPlus,
} from "@/modules/updates/server";
import { prisma } from "@/server/db";
import { requireEdit } from "@/server/guards";
import { redirigerAvecMessage, traiterFormulaire } from "@/server/http";
import { invalidateNavCounts } from "@/server/nav";

/** POST /updates/create — une mise à jour, plus une par serveur coché dans « Appliquer aussi à ». */
export async function POST(req: Request) {
  return traiterFormulaire(req, async (form) => {
    const user = await requireEdit("updates");
    const name = await nomDe(form);
    if (!name) return redirigerAvecMessage("/updates/create", "Le nom est obligatoire.", "danger");
    const saisie = await depuisFormulaire(form, name);
    const autres =
      saisie.systemType === "system" ? await serveursEnPlus(form, saisie.equipmentId) : [];
    // Le nom des copies : celui du serveur à la place du premier quand le nom était le nom
    // proposé (« <serveur> <version> »), sinon le nom saisi suivi du serveur.
    const premier = saisie.equipmentId
      ? await prisma.equipment.findUnique({
          where: { id: saisie.equipmentId },
          select: { name: true },
        })
      : null;
    const version = saisie.latestVersion ?? saisie.currentVersion;
    const nomPropose = premier ? nomAutomatique(premier.name, version) : null;
    const serveurs = await prisma.equipment.findMany({
      where: { id: { in: autres } },
      select: { id: true, name: true },
    });
    const fiches = [
      saisie,
      ...serveurs.map((s) => ({
        ...saisie,
        equipmentId: s.id,
        name: name === nomPropose ? nomAutomatique(s.name, version) : `${name} (${s.name})`,
      })),
    ];
    for (const data of fiches) {
      const u = await prisma.systemUpdate.create({ data });
      await prisma.updateHistory.create({
        data: {
          updateId: u.id,
          action: "creation",
          comment: `Mise à jour créée : ${u.name}`,
          performedBy: user.username,
        },
      });
      await reporterMajOs(u.equipmentId, u.osUpdates, u.lastUpdate);
    }
    invalidateNavCounts();
    return redirigerAvecMessage(
      "/updates",
      fiches.length > 1 ? `${fiches.length} mises à jour ajoutées` : "Mise à jour ajoutée",
      "success",
    );
  });
}
