import { Icone } from "@/components/icones";

/**
 * Colonnes au choix d'une liste, comme celle du matériel : un menu de cases à cocher,
 * le choix gardé dans le navigateur (localStorage). Chaque cellule optionnelle porte
 * `data-col="<clé>"` ; le script masque celles qui ne sont pas cochées.
 */
export function ChoixColonnes({ colonnes }: { colonnes: [string, string][] }) {
  return (
    <div className="dropdown">
      <button
        className="btn btn-outline-secondary dropdown-toggle"
        type="button"
        data-bs-toggle="dropdown"
        data-bs-auto-close="outside"
        title="Colonnes"
        aria-label="Colonnes"
      >
        <Icone bi="bi-layout-three-columns" taille="1em" />
      </button>
      <div
        className="dropdown-menu dropdown-menu-end p-2"
        style={{ maxHeight: 320, overflowY: "auto" }}
      >
        {colonnes.map(([key, label]) => (
          <label key={key} className="dropdown-item d-flex align-items-center gap-2 mb-0">
            <input type="checkbox" className="form-check-input mt-0 col-toggle" value={key} />{" "}
            {label}
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * Script du menu de colonnes. `tableId` : la table concernée. Quand le choix diffère
 * des colonnes par défaut, la table passe en largeur automatique (classe
 * `colonnes-libres`) : les largeurs fixes du `colgroup` ne valent que pour le défaut.
 */
export function scriptColonnes(cle: string, tableId: string, defauts: string[]): string {
  return `(function () {
    var KEY = ${JSON.stringify(cle)};
    var DEFAULT = ${JSON.stringify(defauts)};
    var table = document.getElementById(${JSON.stringify(tableId)});
    if (!table) return;
    function saved() {
        try { return JSON.parse(localStorage.getItem(KEY)) || DEFAULT; } catch (e) { return DEFAULT; }
    }
    function apply(sel) {
        table.querySelectorAll('[data-col]').forEach(function (el) {
            el.style.display = sel.indexOf(el.dataset.col) === -1 ? 'none' : '';
        });
        document.querySelectorAll('.col-toggle').forEach(function (cb) {
            cb.checked = sel.indexOf(cb.value) !== -1;
        });
        var parDefaut = sel.length === DEFAULT.length && DEFAULT.every(function (k) { return sel.indexOf(k) !== -1; });
        table.classList.toggle('colonnes-libres', !parDefaut);
    }
    apply(saved());
    document.querySelectorAll('.col-toggle').forEach(function (cb) {
        cb.addEventListener('change', function () {
            var s = [];
            document.querySelectorAll('.col-toggle:checked').forEach(function (c) { s.push(c.value); });
            try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
            apply(s);
        });
    });
})();`;
}
