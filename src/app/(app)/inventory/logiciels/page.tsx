import { ChoixColonnes, scriptColonnes } from "@/components/colonnes";
import { Icone } from "@/components/icones";
import { Barre, PaginationBar } from "@/components/liste";
import { ScriptDiffere } from "@/components/scripts";
import { dateCourte } from "@/lib/libelles";
import {
  authModeLabel,
  criticalityColor,
  criticalityLabel,
  gdprLocationLabel,
  lifecycleColor,
  lifecycleLabel,
  sourceTypeLabel,
} from "@/modules/software/server";
import { prisma } from "@/server/db";
import { chargerLogiciels } from "@/server/donnees";
import { contexteModule } from "@/server/module";
import { paginate, resolvePerPage } from "@/server/paging";
import { simplifier } from "@/server/suivi";
import { triNoms } from "@/server/tri-fiches";

export const metadata = { title: "Logiciels métiers - Sentinelle" };

type Params = Promise<Record<string, string | string[] | undefined>>;

// Colonnes au choix (comme pour le matériel). Le nom du logiciel reste toujours affiché.
const COLONNES: [string, string][] = [
  ["editeur", "Éditeur"],
  ["services", "Services"],
  ["criticite", "Criticité"],
  ["cycle", "Cycle de vie"],
  ["hebergement", "Hébergement"],
  ["version", "Version"],
  ["technologie", "Technologie"],
  ["serveurs", "Serveurs"],
  ["responsable", "Responsable"],
  ["responsable_tech", "Responsable technique"],
  ["source", "Type de licence"],
  ["auth", "Authentification"],
  ["utilisateurs", "Utilisateurs"],
  ["mise_en_service", "Mise en service"],
  ["rgpd", "Données personnelles"],
  ["localisation", "Localisation des données"],
  ["url", "Adresse"],
  ["description", "Description"],
];
const DEFAUTS = ["editeur", "services", "criticite", "cycle", "hebergement"];
const SUPPLEMENTAIRES = COLONNES.filter(([k]) => !DEFAUTS.includes(k));
const HEBERGEMENT: Record<string, string> = {
  saas: "SaaS",
  hybride: "Hybride",
  on_premise: "On premise",
};

/** software/list.html */
export default async function SoftwareList({ searchParams }: { searchParams: Params }) {
  const page = await contexteModule("software");
  const params = await searchParams;
  const q = String(params.q ?? "").trim();
  const host = String(params.host ?? "").trim();
  const tous = await chargerLogiciels();
  // Par nom, en français sans casse ni accents (le même ordre que les chevrons).
  tous.sort(triNoms);
  const totalAll = tous.length;
  const match: Record<string, (s: (typeof tous)[number]) => boolean> = {
    docker: (s) => s.isDocker,
    saas: (s) => s.hosting === "saas" || s.hosting === "hybride",
    onprem: (s) => s.hosting === "on_premise" || s.hosting === "hybride",
  };
  const counts = Object.fromEntries(
    Object.entries(match).map(([k, fn]) => [k, tous.filter(fn).length]),
  );
  const ids = tous.map((s) => s.id);
  const [technos, services, serveurs] = await Promise.all([
    prisma.referential.findMany({
      where: { id: { in: tous.map((s) => s.technologyId).filter((x): x is number => x !== null) } },
    }),
    prisma.softwareService.findMany({
      where: { softwareId: { in: ids } },
      orderBy: { userServiceId: "asc" },
      include: { userService: { select: { name: true } } },
    }),
    prisma.softwareEquipment.findMany({
      where: { softwareId: { in: ids } },
      include: { equipment: { select: { name: true } } },
    }),
  ]);
  const technoPar = new Map(technos.map((t) => [t.id, t.label]));
  const servicesPar = new Map<number, string[]>();
  for (const l of services)
    servicesPar.set(l.softwareId, [...(servicesPar.get(l.softwareId) ?? []), l.userService.name]);
  const serveursPar = new Map<number, string[]>();
  for (const l of serveurs)
    serveursPar.set(l.softwareId, [...(serveursPar.get(l.softwareId) ?? []), l.equipment.name]);
  let items = host in match ? tous.filter(match[host]) : tous;
  // Recherche sur tous les champs : texte du logiciel, libellés et fiches liées.
  if (q) {
    const ql = simplifier(q.trim());
    items = items.filter((s) => {
      const texte = [
        ...Object.values(s).filter((v) => typeof v === "string" || typeof v === "number"),
        s.supplier?.name,
        s.technologyId ? technoPar.get(s.technologyId) : "",
        HEBERGEMENT[s.hosting],
        lifecycleLabel(s),
        s.sourceType ? sourceTypeLabel(s) : "",
        s.authMode ? authModeLabel(s) : "",
        s.criticality ? criticalityLabel(s) : "",
        ...(servicesPar.get(s.id) ?? []),
        ...(serveursPar.get(s.id) ?? []),
      ].join(" ");
      return simplifier(texte).includes(ql);
    });
  }
  const perPage = await resolvePerPage(params, page.user, "software.list");
  const [rows, p] = paginate(items, params, perPage);
  const { user } = page;
  const qs = q ? `&q=${encodeURIComponent(q)}` : "";
  const tabs: [string, string, number][] = [
    ["", "Tous", totalAll],
    ["docker", "Docker", counts.docker],
    ["saas", "SaaS", counts.saas],
    ["onprem", "On premise", counts.onprem],
  ];
  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            Logiciels <span className="page-count">{p.total}</span>
          </h1>
          <p className="page-subtitle">
            Applications métiers, hébergement, éditeur et mises à jour
          </p>
        </div>
        <div className="page-actions">
          <a
            href="/data/excel/logiciels.xlsx"
            className="btn btn-outline-secondary"
            title="Exporter toute la liste au format Excel"
          >
            <Icone bi="bi-file-earmark-excel" taille="1em" classes="me-1" /> Excel
          </a>
          {user.canEdit("software") ? (
            <a href="/inventory/logiciels/create" className="btn btn-primary">
              <Icone bi="bi-plus-lg" taille="1em" classes="me-1" /> Nouveau logiciel
            </a>
          ) : null}
        </div>
      </div>

      <Barre
        q={q}
        hidden={{ host }}
        pathname={page.pathname}
        search={page.search}
        placeholder="Rechercher dans tous les champs…"
        droite={<ChoixColonnes colonnes={COLONNES} />}
        segments={
          <div className="seg-tabs">
            {tabs.map(([val, lbl, cnt]) => (
              <a
                key={val}
                className={`seg-tab${host === val ? " active" : ""}`}
                href={`/inventory/logiciels?host=${val}${qs}`}
              >
                {val === "docker" ? <i className="icon-docker me-1" /> : null}
                {lbl} <span className="seg-tab-count">{cnt}</span>
              </a>
            ))}
          </div>
        }
      />

      <div className="data-card">
        <div className="table-responsive">
          <table className="table table-hover mb-0 align-middle tableau-logiciels" id="swTable">
            <colgroup>
              <col style={{ width: "35%" }} />
              <col style={{ width: "30%" }} />
              <col style={{ width: "35%" }} />
              <col style={{ width: 92 }} />
              <col style={{ width: 118 }} />
              <col style={{ width: 124 }} />
            </colgroup>
            <thead>
              <tr>
                <th>Logiciel</th>
                <th data-col="editeur">Éditeur</th>
                <th data-col="services">Services</th>
                <th data-col="criticite" className="text-center pe-0">
                  Criticité
                </th>
                <th data-col="cycle" className="text-center pe-0">
                  Cycle de vie
                </th>
                <th data-col="hebergement" className="text-center pe-0">
                  Hébergement
                </th>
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
                  const cc = criticalityColor(s);
                  const lc = lifecycleColor(s);
                  const techno = s.technologyId ? technoPar.get(s.technologyId) : null;
                  const valeurs: Record<string, string> = {
                    version: s.version ?? "",
                    technologie: techno ?? "",
                    serveurs: (serveursPar.get(s.id) ?? []).join(", "),
                    responsable: s.responsible ?? "",
                    responsable_tech: s.techResponsible ?? "",
                    source: s.sourceType ? sourceTypeLabel(s) : "",
                    auth: s.authMode ? authModeLabel(s) : "",
                    utilisateurs:
                      s.usersCount != null
                        ? `${s.usersCount}${s.usersMax ? ` / ${s.usersMax}` : ""}`
                        : "",
                    mise_en_service: s.serviceDate ? dateCourte(s.serviceDate) : "",
                    rgpd: s.gdprPersonalData ? "Oui" : "Non",
                    localisation: s.gdprPersonalData ? gdprLocationLabel(s) : "",
                    description: s.description ?? "",
                  };
                  return (
                    <tr key={s.id}>
                      <td className="cell-logiciel">
                        <span className="d-flex align-items-center gap-1">
                          <a
                            href={`/inventory/logiciels/${s.id}`}
                            className="fw-medium text-decoration-none text-truncate"
                            style={{ minWidth: 0 }}
                            title={s.name}
                          >
                            {s.name}
                          </a>
                          {s.url ? (
                            <a
                              href={s.url}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="text-faint flex-shrink-0"
                              title={`Ouvrir ${s.url}`}
                              aria-label="Ouvrir le site du logiciel"
                            >
                              <Icone bi="bi-box-arrow-up-right" taille="1em" />
                            </a>
                          ) : null}
                          {s.isDocker ? (
                            <i
                              className="icon-docker flex-shrink-0"
                              title="Conteneurisé (Docker)"
                              aria-label="Conteneurisé (Docker)"
                            />
                          ) : null}
                        </span>
                        {techno ? (
                          <small className="d-block text-truncate text-faint">{techno}</small>
                        ) : null}
                      </td>
                      <td data-col="editeur" className="text-truncate">
                        {s.internalDev ? (
                          <span className="text-muted" title="Développement interne">
                            Développement interne
                          </span>
                        ) : s.supplier ? (
                          <a
                            href={`/suppliers/${s.supplierId}`}
                            className="text-decoration-none"
                            title={s.supplier.name}
                          >
                            {s.supplier.name}
                          </a>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td data-col="services" className="cell-services text-muted">
                        {(servicesPar.get(s.id) ?? []).join(" · ") || "—"}
                      </td>
                      <td data-col="criticite" className="text-center pe-0">
                        {s.criticality ? (
                          <span
                            className={`badge-status ${cc === "secondary" ? "badge-muted" : `badge-${cc}`}`}
                          >
                            {criticalityLabel(s).split(" - ").pop()}
                          </span>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </td>
                      <td data-col="cycle" className="text-center pe-0">
                        <span
                          className={`badge-status ${lc === "secondary" ? "badge-muted" : `badge-${lc}`}`}
                        >
                          {lifecycleLabel(s)}
                        </span>
                      </td>
                      <td data-col="hebergement" className="text-center pe-0">
                        {s.hosting === "saas" ? (
                          <span className="badge-status badge-info">SaaS</span>
                        ) : s.hosting === "hybride" ? (
                          <span className="badge-status badge-warning">Hybride</span>
                        ) : (
                          <span className="badge-status badge-accent">On premise</span>
                        )}
                      </td>
                      {SUPPLEMENTAIRES.map(([k]) => (
                        <td key={k} data-col={k}>
                          {k === "url" && s.url ? (
                            <a href={s.url} target="_blank" rel="noreferrer noopener">
                              <small>{s.url}</small>
                            </a>
                          ) : (
                            <small className={valeurs[k] ? undefined : "text-faint"}>
                              {valeurs[k] || "—"}
                            </small>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={COLONNES.length + 1} className="text-center py-4 text-muted">
                    <Icone bi="bi-window-stack" taille="1em" style="font-size: 2rem;" />
                    <p className="mt-2 mb-0">
                      Aucun logiciel.{" "}
                      {user.canEdit("software") ? (
                        <a
                          href="/inventory/logiciels/create"
                          className="btn btn-sm btn-primary mt-1"
                        >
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
      <ScriptDiffere code={scriptColonnes("sw_cols_v1", "swTable", DEFAUTS)} nonce={page.nonce} />
    </>
  );
}
