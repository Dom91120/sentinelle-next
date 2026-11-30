import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const versions = new Map<string, string>();

/**
 * L'adresse d'un fichier de `public/` suivie d'une empreinte de son contenu
 * (`/js/onglets.js?v=1a2b3c4d5e`), comme `static_v` de Sentinelle pour la feuille de style.
 * L'empreinte change avec le fichier : le navigateur peut le garder en cache sans le
 * redemander (voir les en-têtes de next.config.ts), et prend la nouvelle version après
 * un déploiement. Calculée une fois par fichier et par démarrage du serveur.
 */
export function versionnee(url: string): string {
  if (!url.startsWith("/") || url.includes("?")) return url;
  let v = versions.get(url);
  if (v === undefined) {
    try {
      const octets = readFileSync(path.join(process.cwd(), "public", url));
      v = createHash("sha256").update(octets).digest("hex").slice(0, 10);
    } catch {
      v = "";
    }
    versions.set(url, v);
  }
  return v ? `${url}?v=${v}` : url;
}
