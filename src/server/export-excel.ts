/**
 * Exports Excel des listes du parc : matériel, logiciels, fournisseurs, contrats.
 * Toutes les fiches actives, toutes les colonnes (le choix de colonnes de l'écran ne
 * vaut que pour l'affichage). Une feuille, en-tête figé et filtrable.
 */
import {
  CRITICALITY_LABELS,
  ENVIRONMENT_LABELS,
  EQUIPMENT_FAMILY_LABELS,
  EQUIPMENT_KIND_LABELS,
  equipmentFamily,
} from "@/lib/constantes";
import { aujourdhui, STATUS_LABELS } from "@/lib/libelles";
import { contractActionDeadline, contractKindLabel } from "@/lib/statuts";
import { natureLabel } from "@/modules/contracts/server";
import {
  authModeLabel,
  criticalityLabel,
  gdprLocationLabel,
  hostingLabel,
  lifecycleLabel,
  sourceTypeLabel,
} from "@/modules/software/server";
import { kindLabel as supplierKindLabel } from "@/modules/suppliers/server";
import { prisma } from "@/server/db";
import { chargerEquipements, chargerLogiciels } from "@/server/donnees";
import type { CurrentUser } from "@/server/guards";

type Valeur = string | number | Date | null | undefined;
type Colonne<T> = [string, (x: T) => Valeur, number?];

export const LISTES_EXCEL = {
  materiel: { categorie: "inventory", titre: "Matériel" },
  logiciels: { categorie: "software", titre: "Logiciels" },
  fournisseurs: { categorie: "suppliers", titre: "Fournisseurs" },
  contrats: { categorie: "contracts", titre: "Contrats" },
} as const;
export type ListeExcel = keyof typeof LISTES_EXCEL;

const ouiNon = (b: boolean | null | undefined) => (b ? "Oui" : "Non");
const joindre = (lst: (string | null | undefined)[]) => lst.filter(Boolean).join(", ");

/** Le classeur d'une liste, en octets. */
export async function classeur(liste: ListeExcel, _user: CurrentUser): Promise<Buffer> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sentinelle";
  wb.created = new Date();
  const { titre } = LISTES_EXCEL[liste];
  const ws = wb.addWorksheet(titre, { views: [{ state: "frozen", ySplit: 1 }] });

  const remplir = <T>(colonnes: Colonne<T>[], lignes: T[]) => {
    ws.columns = colonnes.map(([entete, , largeur]) => ({
      header: entete,
      width: largeur ?? Math.max(12, entete.length + 4),
    }));
    for (const x of lignes) {
      const ligne = ws.addRow(colonnes.map(([, f]) => f(x) ?? null));
      ligne.eachCell((c) => {
        if (c.value instanceof Date) c.numFmt = "dd/mm/yyyy";
      });
    }
    const entete = ws.getRow(1);
    entete.font = { bold: true };
    entete.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: colonnes.length } };
  };

  if (liste === "materiel") {
    const items = await chargerEquipements();
    const ids = items.map((e) => e.id);
    const [logiciels, referents] = await Promise.all([
      prisma.softwareEquipment.findMany({
        where: { equipmentId: { in: ids } },
        include: { software: { select: { name: true } } },
      }),
      prisma.user.findMany({ select: { id: true, name: true, username: true } }),
    ]);
    const logicielsPar = new Map<number, string[]>();
    for (const l of logiciels)
      logicielsPar.set(l.equipmentId, [
        ...(logicielsPar.get(l.equipmentId) ?? []),
        l.software.name,
      ]);
    const nomCompte = new Map(referents.map((u) => [u.id, u.name.trim() || u.username]));
    type E = (typeof items)[number];
    const colonnes: Colonne<E>[] = [
      ["Nom", (e) => e.name, 24],
      ["Famille", (e) => EQUIPMENT_FAMILY_LABELS[equipmentFamily(e.kind)]],
      ["Type", (e) => EQUIPMENT_KIND_LABELS[e.kind] ?? e.kind],
      ["Environnement", (e) => ENVIRONMENT_LABELS[e.environment ?? ""] ?? e.environment],
      ["Criticité", (e) => (e.criticality ? CRITICALITY_LABELS[e.criticality] : null)],
      ["Statut", (e) => STATUS_LABELS[e.status] ?? e.status],
      ["Points d'attention", (e) => e.reasons.join(" · "), 30],
      ["Référent technique", (e) => (e.techReferentId ? nomCompte.get(e.techReferentId) : null)],
      ["OS", (e) => e.os],
      ["Version OS", (e) => e.osVersion],
      ["MAJ OS", (e) => e.osLastUpdate],
      ["Adresse IP", (e) => e.ipAddress, 16],
      ["Masque", (e) => e.netmask],
      ["VLAN", (e) => e.vlan],
      ["Serveur hôte", (e) => e.hostServer],
      ["Hyperviseur", (e) => e.hypervisor],
      ["(v)CPU", (e) => e.vcpu],
      ["RAM (Go)", (e) => e.ramGo],
      ["HDD 1 (Go)", (e) => e.hdd1Go],
      ["HDD 2 (Go)", (e) => e.hdd2Go],
      ["HDD 3 (Go)", (e) => e.hdd3Go],
      ["Constructeur / Modèle", (e) => e.manufacturerModel, 22],
      ["N° de série", (e) => e.serialNumber],
      ["Service Tag", (e) => e.serviceTag],
      ["Achat", (e) => e.purchaseDate],
      ["Fin de garantie", (e) => e.warrantyEnd],
      ["Maintenance", (e) => e.maintenanceContract],
      ["Fournisseur", (e) => e.supplier?.name],
      ["Emplacement", (e) => e.location],
      ["Administration", (e) => e.managementUrl, 24],
      ["Ports", (e) => e.ports],
      ["Protocoles", (e) => e.protocols],
      ["Capacité (To)", (e) => e.capacityTo],
      ["Utilisé (To)", (e) => e.usedTo],
      ["RAID", (e) => e.raid],
      ["Accès", (e) => e.access],
      ["Rôle", (e) => e.rolePrincipal, 22],
      ["Logiciels", (e) => joindre(logicielsPar.get(e.id) ?? []), 30],
      ["Services", (e) => e.userServices, 22],
      ["Usage", (e) => e.usage],
      ["Supervision", (e) => e.supervision || (e.supervised ? "Oui" : "")],
      ["Cyberwatch", (e) => ouiNon(e.cyberwatch)],
      ["NinjaOne", (e) => ouiNon(e.ninjaOne)],
      ["PRA / PCA", (e) => e.praPca],
      ["Sauvegarde 1", (e) => joindre([e.backup1, e.backup1Freq])],
      ["Sauvegarde 2", (e) => joindre([e.backup2, e.backup2Freq])],
      ["Observations", (e) => e.observations, 40],
    ];
    remplir(
      colonnes,
      items.sort((a, b) => a.name.localeCompare(b.name, "fr")),
    );
  } else if (liste === "logiciels") {
    const items = await chargerLogiciels();
    const ids = items.map((s) => s.id);
    const [technos, services, serveurs] = await Promise.all([
      prisma.referential.findMany({
        where: { id: { in: items.map((s) => s.technologyId).filter((x): x is number => !!x) } },
      }),
      prisma.softwareService.findMany({
        where: { softwareId: { in: ids } },
        include: { userService: { select: { name: true } } },
      }),
      prisma.softwareEquipment.findMany({
        where: { softwareId: { in: ids } },
        include: { equipment: { select: { name: true } } },
      }),
    ]);
    const techno = new Map(technos.map((t) => [t.id, t.label]));
    const par = <L extends { softwareId: number }>(lst: L[], nom: (l: L) => string) => {
      const m = new Map<number, string[]>();
      for (const l of lst) m.set(l.softwareId, [...(m.get(l.softwareId) ?? []), nom(l)]);
      return m;
    };
    const servicesPar = par(services, (l) => l.userService.name);
    const serveursPar = par(serveurs, (l) => l.equipment.name);
    type S = (typeof items)[number];
    const colonnes: Colonne<S>[] = [
      ["Logiciel", (s) => s.name, 24],
      ["Version", (s) => s.version],
      ["Éditeur", (s) => (s.internalDev ? "Développement interne" : s.supplier?.name), 22],
      ["Statut", (s) => STATUS_LABELS[s.status] ?? s.status],
      ["Criticité", (s) => (s.criticality ? criticalityLabel(s) : null)],
      ["Cycle de vie", (s) => lifecycleLabel(s)],
      ["Hébergement", (s) => hostingLabel(s)],
      ["Docker", (s) => ouiNon(s.isDocker)],
      ["Technologie", (s) => (s.technologyId ? techno.get(s.technologyId) : null)],
      ["Type de licence", (s) => (s.sourceType ? sourceTypeLabel(s) : null)],
      ["Authentification", (s) => (s.authMode ? authModeLabel(s) : null)],
      ["Authentification forte", (s) => ouiNon(s.authStrong)],
      ["Utilisateurs", (s) => s.usersCount],
      ["Utilisateurs max", (s) => s.usersMax],
      ["Mise en service", (s) => s.serviceDate],
      ["Responsable", (s) => s.responsible],
      ["Courriel responsable", (s) => s.responsibleEmail, 24],
      ["Responsable technique", (s) => s.techResponsible],
      ["Courriel resp. technique", (s) => s.techResponsibleEmail, 24],
      ["Services", (s) => joindre(servicesPar.get(s.id) ?? []), 30],
      ["Serveurs", (s) => joindre(serveursPar.get(s.id) ?? []), 30],
      ["Données personnelles", (s) => ouiNon(s.gdprPersonalData)],
      ["Catégories de données", (s) => s.gdprCategories],
      ["Réf. registre RGPD", (s) => s.gdprRegistryRef],
      ["Localisation des données", (s) => (s.gdprPersonalData ? gdprLocationLabel(s) : null)],
      ["Adresse", (s) => s.url, 28],
      ["Description", (s) => s.description, 40],
    ];
    remplir(
      colonnes,
      items.sort((a, b) => a.name.localeCompare(b.name, "fr")),
    );
  } else if (liste === "fournisseurs") {
    const items = await prisma.supplier.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: {
        software: { where: { isActive: true }, select: { name: true } },
        contracts: { where: { isActive: true }, select: { name: true } },
      },
    });
    type F = (typeof items)[number];
    const colonnes: Colonne<F>[] = [
      ["Fournisseur", (s) => s.name, 24],
      ["Type", (s) => supplierKindLabel(s)],
      ["N° client", (s) => s.customerRef],
      ["Site", (s) => s.website, 24],
      ["Adresse", (s) => s.address, 24],
      ["Code postal", (s) => s.postalCode],
      ["Ville", (s) => s.city],
      ["Contact commercial", (s) => s.commercialContact || s.contactName],
      ["Courriel commercial", (s) => s.commercialEmail || s.email, 24],
      ["Téléphone commercial", (s) => s.commercialPhone || s.phone],
      ["Second contact commercial", (s) => s.commercialContact2],
      ["Courriel second contact", (s) => s.commercialEmail2, 24],
      ["Téléphone second contact", (s) => s.commercialPhone2],
      ["Portail support", (s) => s.supportUrl, 24],
      ["Courriel support", (s) => s.supportEmail, 24],
      ["Téléphone support", (s) => s.supportPhone],
      ["Horaires", (s) => joindre([s.hours, s.hours2])],
      ["Contact administratif", (s) => s.adminContact],
      ["Courriel administratif", (s) => s.adminEmail, 24],
      ["Téléphone administratif", (s) => s.adminPhone],
      ["DPO", (s) => s.dpoContact],
      ["Courriel DPO", (s) => s.dpoEmail, 24],
      ["Téléphone DPO", (s) => s.dpoPhone],
      ["Logiciels", (s) => joindre(s.software.map((x) => x.name)), 30],
      ["Contrats", (s) => joindre(s.contracts.map((x) => x.name)), 30],
      ["Notes", (s) => s.notes, 40],
    ];
    remplir(colonnes, items);
  } else {
    const today = aujourdhui();
    const items = await prisma.contract.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: {
        kindRef: true,
        supplier: true,
        software: { include: { software: { select: { name: true } } } },
        equipments: { include: { equipment: { select: { name: true } } } },
      },
    });
    type C = (typeof items)[number];
    const colonnes: Colonne<C>[] = [
      ["Référence", (c) => c.reference],
      ["Contrat", (c) => c.name, 30],
      ["Type", (c) => contractKindLabel(c)],
      ["Nature", (c) => natureLabel(c)],
      ["Fournisseur", (c) => c.supplier?.name, 22],
      ["Réf. fournisseur", (c) => c.supplierReference],
      [
        "Couvre",
        (c) =>
          joindre([
            ...c.software.map((l) => l.software.name),
            ...c.equipments.map((l) => l.equipment.name),
          ]),
        30,
      ],
      ["Début", (c) => c.startDate],
      ["Fin", (c) => c.endDate],
      ["Agir avant", (c) => contractActionDeadline(c)],
      ["Préavis (jours)", (c) => c.noticeDays],
      ["Durée ferme (ans)", (c) => c.firmYears],
      ["Reconductions", (c) => c.renewals],
      ["Durée reconduction (ans)", (c) => c.renewalYears],
      ["Reconduction tacite", (c) => ouiNon(c.autoRenew)],
      ["Montant annuel (€)", (c) => c.costYearly],
      ["Montant annuel max (€)", (c) => c.costMaxYearly],
      ["Coût total (€)", (c) => c.costTotal],
      ["Code budgétaire", (c) => c.budgetCode],
      ["Commande signée le", (c) => c.orderSignedOn],
      ["Échu", (c) => ouiNon(!!c.endDate && c.endDate.getTime() < today.getTime())],
      ["Description", (c) => c.description, 40],
    ];
    remplir(colonnes, items);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
