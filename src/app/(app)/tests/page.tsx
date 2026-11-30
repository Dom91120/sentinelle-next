import { Icone } from "@/components/icones";
import { Barre, Cellule, CsvToolbar, PaginationBar, Vide } from "@/components/liste";
import { DelaiBadge, StatusBadge } from "@/components/macros";
import { TEST_TYPE_LABELS, TEST_TYPES } from "@/lib/constantes";
import { dateCourte, STATUS_LABELS } from "@/lib/libelles";
import { chargerTests } from "@/server/donnees";
import { contexteModule } from "@/server/module";
import { paginate, resolvePerPage, textSearch } from "@/server/paging";
import { triTests } from "@/server/tri-fiches";

export const metadata = { title: "Tests - Sentinelle" };

type Params = Promise<Record<string, string | string[] | undefined>>;

/** tests/list.html */
export default async function TestsList({ searchParams }: { searchParams: Params }) {
  const page = await contexteModule("tests");
  const params = await searchParams;
  const q = String(params.q ?? "").trim();
  const un = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const tous = await chargerTests();
  // Par statut puis prochaine échéance, le plus urgent en tête (le même ordre que les chevrons).
  tous.sort(triTests);
  // Filtres : type (onglets), statut et personne attribuée.
  const type = un("type") in TEST_TYPE_LABELS ? un("type") : "";
  const statut = un("status") in STATUS_LABELS ? un("status") : "";
  const assigne = un("assignee");
  const nomAssigne = (t: (typeof tous)[number]) =>
    t.assignee ? t.assignee.name || t.assignee.username : "";
  const assignes = [
    ...new Map(tous.filter((t) => t.assignee).map((t) => [t.assigneeId, nomAssigne(t)])),
  ].sort((a, b) => a[1].localeCompare(b[1], "fr"));
  let tests = tous.filter(
    (t) =>
      (!statut || t.status === statut) &&
      (!assigne || (assigne === "none" ? !t.assigneeId : t.assigneeId === assigne)),
  );
  const parType = new Map<string, number>();
  for (const t of tests) parType.set(t.testType, (parType.get(t.testType) ?? 0) + 1);
  const totalFiltre = tests.length;
  if (type) tests = tests.filter((t) => t.testType === type);
  tests = textSearch(tests, q, ["name", "testType", "description"]);
  const perPage = await resolvePerPage(params, page.user, "tests.list");
  const [rows, p] = paginate(tests, params, perPage);
  const { user, csrf } = page;
  // Lien de la liste en gardant les filtres en cours, sauf ceux qu'on change.
  const lien = (modifs: Record<string, string>) => {
    const a = new URLSearchParams();
    const courant: Record<string, string> = { q, type, status: statut, assignee: assigne };
    for (const [k, v] of Object.entries({ ...courant, ...modifs })) if (v) a.set(k, v);
    const s = a.toString();
    return s ? `/tests?${s}` : "/tests";
  };
  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            Tests <span className="page-count">{p.total}</span>
          </h1>
          <p className="page-subtitle">
            Restaurations, sauvegardes sur clé, vérifications d'intégrité : les tests à refaire
            régulièrement
          </p>
        </div>
        <div className="page-actions">
          <a href="/tests/kanban" className="btn btn-outline-secondary">
            <Icone bi="bi-kanban" taille="1em" classes="me-1" /> Kanban
          </a>
          <CsvToolbar csvKey="tests" canEdit={user.canEdit("tests")} csrf={csrf} />
          {user.canEdit("tests") ? (
            <a href="/tests/create" className="btn btn-primary">
              <Icone bi="bi-plus-lg" taille="1em" classes="me-1" /> Nouveau test
            </a>
          ) : null}
        </div>
      </div>

      <Barre
        q={q}
        hidden={{ type, status: statut, assignee: assigne }}
        pathname={page.pathname}
        search={page.search}
        segments={
          <div className="seg-tabs">
            <a className={`seg-tab${!type ? " active" : ""}`} href={lien({ type: "" })}>
              Tous <span className="seg-tab-count">{totalFiltre}</span>
            </a>
            {TEST_TYPES.filter(([v]) => parType.get(v)).map(([v, l]) => (
              <a
                key={v}
                className={`seg-tab${type === v ? " active" : ""}`}
                href={lien({ type: v })}
              >
                {l} <span className="seg-tab-count">{parType.get(v)}</span>
              </a>
            ))}
          </div>
        }
      />

      <form method="GET" className="d-flex flex-wrap align-items-end gap-2 mb-3">
        {q ? <input type="hidden" name="q" value={q} /> : null}
        {type ? <input type="hidden" name="type" value={type} /> : null}
        <div>
          <label className="form-label small mb-1" htmlFor="filtreStatut">
            Statut
          </label>
          <select
            id="filtreStatut"
            name="status"
            className="form-select form-select-sm"
            defaultValue={statut}
          >
            <option value="">Tous</option>
            {Object.entries(STATUS_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label small mb-1" htmlFor="filtreAssigne">
            Attribué à
          </label>
          <select
            id="filtreAssigne"
            name="assignee"
            className="form-select form-select-sm"
            defaultValue={assigne}
          >
            <option value="">Tout le monde</option>
            <option value="none">Personne</option>
            {assignes.map(([id, nom]) => (
              <option key={id} value={id ?? ""}>
                {nom}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-sm btn-outline-secondary">
          <Icone bi="bi-funnel" taille="1em" classes="me-1" /> Filtrer
        </button>
        {statut || assigne ? (
          <a href={lien({ status: "", assignee: "" })} className="btn btn-sm btn-ghost">
            Effacer les filtres
          </a>
        ) : null}
      </form>

      <div className="data-card">
        <div className="table-responsive">
          <table className="table table-hover mb-0 js-filterable">
            <thead>
              <tr>
                <th>Test</th>
                <th>Catégorie</th>
                <th>Attribué à</th>
                <th>Prochaine échéance</th>
                <th>Dernière exécution</th>
                <th>Statut</th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((test) => (
                  <tr key={test.id} className={`row-${test.status}`}>
                    <td>
                      <a href={`/tests/${test.id}`} className="fw-medium text-decoration-none">
                        {test.name}
                      </a>
                      {test.software ? (
                        <small className="d-block text-muted">{test.software.name}</small>
                      ) : null}
                    </td>
                    <td>
                      <small>{TEST_TYPE_LABELS[test.testType] ?? test.testType}</small>
                    </td>
                    <td>
                      {nomAssigne(test) ? (
                        <small>{nomAssigne(test)}</small>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td>
                      {test.nextDue ? (
                        <Cellule
                          principal={dateCourte(test.nextDue)}
                          secondaire={<DelaiBadge days={test.nextDue} status={test.status} />}
                        />
                      ) : (
                        <span className="text-muted">à planifier</span>
                      )}
                    </td>
                    <td>{test.lastPerformed ? dateCourte(test.lastPerformed) : "—"}</td>
                    <td>
                      <StatusBadge status={test.status} />
                    </td>
                  </tr>
                ))
              ) : (
                <Vide
                  colonnes={6}
                  message="Aucun test."
                  urlAjout={user.canEdit("tests") ? "/tests/create" : null}
                />
              )}
            </tbody>
          </table>
        </div>
      </div>
      <PaginationBar p={p} pathname={page.pathname} search={page.search} />
    </>
  );
}
