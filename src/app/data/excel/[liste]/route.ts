import { aujourdhui } from "@/lib/libelles";
import { classeur, LISTES_EXCEL, type ListeExcel } from "@/server/export-excel";
import { requireView } from "@/server/guards";
import { pasTrouve } from "@/server/http";

/** GET /data/excel/<liste>.xlsx : export Excel d'une liste du parc (matériel, logiciels…). */
export async function GET(_req: Request, { params }: { params: Promise<{ liste: string }> }) {
  const liste = (await params).liste.replace(/\.xlsx$/, "");
  if (!(liste in LISTES_EXCEL)) return pasTrouve();
  const { categorie, titre } = LISTES_EXCEL[liste as ListeExcel];
  const user = await requireView(categorie);
  const octets = await classeur(liste as ListeExcel, user);
  const nom = `${titre.normalize("NFD").replace(/[̀-ͯ]/g, "")}_${aujourdhui().toISOString().slice(0, 10)}.xlsx`;
  return new Response(new Uint8Array(octets), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nom}"`,
      "Cache-Control": "no-store",
    },
  });
}
