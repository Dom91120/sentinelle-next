import { ChoixColonnes, scriptColonnes } from "@/components/colonnes";
import { Icone } from "@/components/icones";
import { Barre, PaginationBar } from "@/components/liste";
import { ScriptDiffere } from "@/components/scripts";
import { kindLabel, SEARCH_FIELDS } from "@/modules/suppliers/server";
import { prisma } from "@/server/db";
import { contexteModule } from "@/server/module";
import { paginate, resolvePerPage, textSearch } from "@/server/paging";
import { triNoms } from "@/server/tri-fiches";

export const metadata = { title: "Fournisseurs - Sentinelle" };

type Params = Promise<Record<string, string | string[] | undefined>>;

// Colonnes au choix (comme pour le matériel). Le nom du fournisseur reste toujours affiché.
const COLONNES: [string, string][] = [
  ["commercial", "Contact commercial"],
  ["support", "Support"],
  ["horaires", "Horaires du support"],
  ["type", "Type"],
  ["ref_client", "N° client"],
  ["adresse", "Adresse"],
  ["ville", "Ville"],
  ["commercial2", "Second contact commercial"],
  ["admin", "Contact administratif"],
  ["dpo", "DPO"],
  ["logiciels", "Logiciels"],
  ["contrats", "Contrats"],
  ["notes", "Notes"],
];
const DEFAUTS = ["commercial", "support", "horaires"];
const SUPPLEMENTAIRES = COLONNES.filter(([k]) => !DEFAUTS.includes(k));

/** « Nom · courriel · téléphone », sans les morceaux vides. */
function contact(...morceaux: (string | null | undefined)[]): string {
  return morceaux.filter(Boolean).join(" · ");
}

/** suppliers/list.html */
export default async function SuppliersList({ searchParams }: { searchParams: Params }) {
  const page = await contexteModule("suppliers");
  const params = await searchParams;
  const q = String(params.q ?? "").trim();
  // Par nom, en français sans casse ni accents (le même ordre que les chevrons).
  let suppliers = (await prisma.supplier.findMany({ where: { isActive: true } })).sort(triNoms);
  suppliers = textSearch(suppliers, q, SEARCH_FIELDS as (keyof (typeof suppliers)[number])[]);
  const perPage = await resolvePerPage(params, page.user, "suppliers.list");
  const [rows, p] = paginate(suppliers, params, perPage);
  const ids = rows.map((s) => s.id);
  const [logiciels, contrats] = await Promise.all([
    prisma.software.findMany({
      where: { supplierId: { in: ids }, isActive: true },
      select: { supplierId: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.contract.findMany({
      where: { supplierId: { in: ids }, isActive: true },
      select: { supplierId: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const regrouper = (lst: { supplierId: number | null; name: string }[]) => {
    const m = new Map<number, string[]>();
    for (const x of lst)
      if (x.supplierId) m.set(x.supplierId, [...(m.get(x.supplierId) ?? []), x.name]);
    return m;
  };
  const logicielsPar = regrouper(logiciels);
  const contratsPar = regrouper(contrats);
  const { user } = page;
  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            Fournisseurs <span className="page-count">{p.total}</span>
          </h1>
          <p className="page-subtitle">
            Qui appeler en cas d'incident : hotlines, n° client, portails
          </p>
        </div>
        <div className="page-actions">
          <a
            href="/data/excel/fournisseurs.xlsx"
            className="btn btn-outline-secondary"
            title="Exporter toute la liste au format Excel"
          >
            <Icone bi="bi-file-earmark-excel" taille="1em" classes="me-1" /> Excel
          </a>
          {user.canEdit("suppliers") ? (
            <a href="/suppliers/create" className="btn btn-primary">
              <Icone bi="bi-plus-lg" taille="1em" classes="me-1" /> Nouveau fournisseur
            </a>
          ) : null}
        </div>
      </div>

      <Barre
        q={q}
        pathname={page.pathname}
        search={page.search}
        droite={<ChoixColonnes colonnes={COLONNES} />}
      />

      <div className="data-card">
        <div className="table-responsive">
          <table className="table table-hover mb-0 tableau-fournisseurs" id="supTable">
            <colgroup>
              <col style={{ width: "26%" }} />
              <col style={{ width: "27%" }} />
              <col style={{ width: "27%" }} />
              <col style={{ width: "20%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>Fournisseur</th>
                <th data-col="commercial">Contact commercial</th>
                <th data-col="support">Support</th>
                <th data-col="horaires">Horaires du support</th>
                {SUPPLEMENTAIRES.map(([k, l]) => (
                  <th key={k} data-col={k}>
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((s) => {
                  const ccNom = s.commercialContact || s.contactName;
                  const ccMail = s.commercialEmail || s.email;
                  const ccTel = s.commercialPhone || s.phone;
                  const valeurs: Record<string, string> = {
                    type: kindLabel(s),
                    ref_client: s.customerRef ?? "",
                    adresse: [s.address, s.postalCode].filter(Boolean).join(" "),
                    ville: s.city ?? "",
                    commercial2: contact(
                      s.commercialContact2,
                      s.commercialEmail2,
                      s.commercialPhone2,
                    ),
                    admin: contact(s.adminContact, s.adminEmail, s.adminPhone),
                    dpo: contact(s.dpoContact, s.dpoEmail, s.dpoPhone),
                    logiciels: (logicielsPar.get(s.id) ?? []).join(", "),
                    contrats: (contratsPar.get(s.id) ?? []).join(", "),
                    notes: s.notes ?? "",
                  };
                  return (
                    <tr key={s.id}>
                      <td>
                        <span className="d-flex align-items-center gap-2">
                          <a
                            href={`/suppliers/${s.id}`}
                            className="fw-medium text-decoration-none text-truncate"
                            style={{ minWidth: 0 }}
                            title={s.name}
                          >
                            {s.name}
                          </a>
                          {s.kind !== "editor" ? (
                            <span className="badge-status badge-muted flex-shrink-0">
                              {kindLabel(s)}
                            </span>
                          ) : null}
                        </span>
                        {s.website ? (
                          <a
                            href={s.website}
                            target="_blank"
                            rel="noopener"
                            className="d-block text-truncate pile-site"
                            title={`Ouvrir ${s.website}`}
                          >
                            {s.website}
                          </a>
                        ) : null}
                      </td>
                      <td data-col="commercial">
                        <div className="pile">
                          {ccMail ? (
                            <a
                              href={`mailto:${ccMail}`}
                              className="pile-principal"
                              title={`Écrire à ${ccMail}`}
                            >
                              <Icone bi="bi-envelope" taille="1em" />
                              <span className="text-truncate">{ccNom || ccMail}</span>
                            </a>
                          ) : ccNom ? (
                            <span className="pile-principal">
                              <span className="text-truncate">{ccNom}</span>
                            </span>
                          ) : null}
                          {ccTel ? (
                            <a
                              href={`tel:${ccTel.replace(/ /g, "")}`}
                              className="pile-faint text-nowrap"
                            >
                              <Icone bi="bi-telephone" taille="1em" />
                              {ccTel}
                            </a>
                          ) : null}
                        </div>
                      </td>
                      <td data-col="support">
                        <div className="pile">
                          {s.supportUrl ? (
                            <a
                              href={s.supportUrl}
                              target="_blank"
                              rel="noopener"
                              className="pile-accent casse"
                              title="Ouvrir le portail support"
                            >
                              <Icone bi="bi-globe2" taille="1em" />
                              {s.supportUrl}
                            </a>
                          ) : null}
                          {s.supportEmail ? (
                            <a
                              href={`mailto:${s.supportEmail}`}
                              className="pile-faint casse"
                              title={`Écrire à ${s.supportEmail}`}
                            >
                              <Icone bi="bi-envelope" taille="1em" />
                              {s.supportEmail}
                            </a>
                          ) : null}
                          {s.supportPhone ? (
                            <a
                              href={`tel:${s.supportPhone.replace(/ /g, "")}`}
                              className="pile-faint text-nowrap"
                            >
                              <Icone bi="bi-telephone" taille="1em" />
                              {s.supportPhone}
                            </a>
                          ) : null}
                        </div>
                      </td>
                      <td data-col="horaires" className="cell-horaires text-muted">
                        {s.hours ? <span className="d-block">{s.hours}</span> : null}
                        {s.hours2 ? <span className="d-block">{s.hours2}</span> : null}
                      </td>
                      {SUPPLEMENTAIRES.map(([k]) => (
                        <td key={k} data-col={k} className="cell-horaires">
                          {valeurs[k]}
                        </td>
                      ))}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={COLONNES.length + 1} className="text-center py-4 text-muted">
                    <Icone bi="bi-building" taille="1em" style="font-size: 2rem;" />
                    <p className="mt-2 mb-0">
                      Aucun fournisseur.{" "}
                      {user.canEdit("suppliers") ? (
                        <a href="/suppliers/create" className="btn btn-sm btn-primary mt-1">
                          <Icone bi="bi-plus-lg" taille="1em" classes="me-1" /> Ajouter le premier
                        </a>
                      ) : null}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PaginationBar p={p} pathname={page.pathname} search={page.search} />
      <ScriptDiffere code={scriptColonnes("sup_cols_v1", "supTable", DEFAUTS)} nonce={page.nonce} />
    </>
  );
}
