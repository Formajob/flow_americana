/**
 * Règles Americana — mêmes interfaces que PAVA, autre métier.
 * Chaque règle = une fonction pure (lignes, params) → anomalies.
 * Entrée : lignes retournées Glovo appariées à SDM, avec les verdicts
 * d'Omar sur la preuve (consultée dans Americana).
 * Identifiants STABLES : `R01|<feuille>|<ligne Excel>` (même format que PAVA).
 * Impact signé : négatif = montant à ne pas rembourser (KFC ne rembourse pas Glovo).
 */

import type { Anomaly, FixAction, PavaParams, PavaRow } from './types';

function base(
  row: PavaRow, regle: string, raison: string, explication: string, solution: string,
  impact: number, confiance: Anomaly['confiance'], fix?: FixAction
): Anomaly {
  return {
    id: `${regle}|${row.feuille}|${row.ligne_excel}`,
    regle,
    feuille: row.feuille,
    ligne_excel: row.ligne_excel,
    cle_com: row.cle_com,
    no_cli: row.no_cli,
    nom_client: row.nom_client,
    raison,
    explication,
    solution,
    impact,
    confiance,
    statut: 'ouvert',
    commentaire: '',
    famille: row.famille,
    periode: row.periode,
    ligne_id: row.ligne_id,
    scope: 'ligne',
    groupe: `${regle}|${raison}`,
    fix,
    conformite: row.conformite || '',
    preuve: row.preuve || '',
  };
}

/** R01 — Preuve du retour absente dans Americana. */
export function r01(rows: PavaRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total || r.preuve !== 'Indispo') continue;
    const m = r.paiement_pav ?? 0;
    out.push(base(r, 'R01', 'Preuve absente',
      `Aucune photo de retour disponible dans Americana pour la commande ${r.cle_com} (${m} MAD). Le retour au store n'est pas prouvé.`,
      'Ne pas rembourser Glovo sur cette commande, ou demander la preuve au store/livreur.',
      -m, 'REGLE'));
  }
  return out;
}

/** R02 — Preuve non conforme : pas de commande sur la photo. */
export function r02(rows: PavaRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total || r.conformite !== 'No') continue;
    const motif = (r.motif_conformite || '').toLowerCase();
    if (!motif.includes('pas de commande')) continue;
    const m = r.paiement_pav ?? 0;
    out.push(base(r, 'R02', 'Pas de commande sur la photo',
      `Photo consultée dans Americana : aucune commande visible (${r.cle_com}, ${m} MAD). Le retour n'est pas prouvé.`,
      'Valider l’incohérence (non remboursable) ou demander une nouvelle photo au store.',
      -m, 'REGLE'));
  }
  return out;
}

/** R03 — Preuve non conforme : commande à l'extérieur du store. */
export function r03(rows: PavaRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total || r.conformite !== 'No') continue;
    const motif = (r.motif_conformite || '').toLowerCase();
    if (!motif.includes('extérieur') && !motif.includes('exterieur')) continue;
    const m = r.paiement_pav ?? 0;
    out.push(base(r, 'R03', 'Commande à l’extérieur du store',
      `Photo prise hors du store pour ${r.cle_com} (${m} MAD) : la remise au store n'est pas établie.`,
      'Valider l’incohérence (non remboursable) ou demander une photo prise dans le store.',
      -m, 'REGLE'));
  }
  return out;
}

/** R04 — Commande introuvable dans SDM après recherche élargie. */
export function r04(rows: PavaRow[], params: PavaParams): Anomaly[] {
  const fen = params.fenetre_jours ?? 4;
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total) continue;
    if (r.sdm_statut !== 'Introuvable' && r.methode !== 'Introuvable dans SDM') continue;
    const m = r.paiement_pav ?? 0;
    out.push(base(r, 'R04', 'Introuvable dans SDM',
      `Aucune commande SDM jumelle (téléphone + fenêtre J±${fen} jours) pour ${r.cle_com} (${m} MAD).`,
      'Vérifier le numéro de téléphone saisi, puis relancer la recherche ou valider l’incohérence.',
      -m, 'REGLE'));
  }
  return out;
}

/** R05 — SDM « Closed » alors que Glovo déclare un retour au store. */
export function r05(rows: PavaRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total || r.sdm_statut !== 'Closed') continue;
    const m = r.paiement_pav ?? 0;
    out.push(base(r, 'R05', 'SDM Closed malgré le retour',
      `La commande SDM est « Closed » alors que Glovo la déclare RETURNED_TO_VENDOR (${r.cle_com}, ${m} MAD). Le store n'a pas marqué « Canceled ».`,
      'Contenu à vérifier avec le store ; à défaut, retour non constaté côté SDM.',
      -m, 'PROBABLE'));
  }
  return out;
}

/** R06 — Non-conforme sans réclamation de store enregistrée. */
export function r06(rows: PavaRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total || r.conformite !== 'No' || r.reclamation) continue;
    out.push(base(r, 'R06', 'Sans réclamation de store',
      `Preuve non conforme et aucune réclamation du store pour ${r.cle_com} : le store n'a pas signalé l'incohérence.`,
      'Relancer le store pour la réclamation, ou valider le non-remboursement.',
      0, 'A_VALIDER'));
  }
  return out;
}

/** R07 — Téléphone à longueur anormale (qualité d'appariement). Correction auto : normaliser. */
export function r07(rows: PavaRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total || !r.tel_anormal) continue;
    out.push(base(r, 'R07', 'Téléphone anormal',
      `Téléphone client à longueur anormale pour ${r.cle_com} : l'appariement Glovo ↔ SDM est fragile.`,
      'Normaliser le numéro (retirer 212 / 0, garder 9 chiffres) puis ré-apparier.',
      0, 'A_VALIDER',
      { type: 'montant', valeur: r.paiement_pav ?? 0, libelle: 'Normaliser le téléphone' }));
  }
  return out;
}

/** R08 — Collision de clé : même téléphone + même jour, plusieurs candidates (INFO). */
export function r08(rows: PavaRow[]): Anomaly[] {
  const out: Anomaly[] = [];
  for (const r of rows) {
    if (r.ligne_total || !r.collision) continue;
    out.push(base(r, 'R08', 'Collision de clé',
      `Plusieurs commandes partagent le même téléphone et le même jour pour ${r.cle_com} : appariement ambigu, revue manuelle recommandée.`,
      'Vérifier la candidate SDM retenue (store, montant, heure).',
      0, 'INFO'));
  }
  return out;
}

export interface RegleMeta {
  id: string;
  nom: string;
  description: string;
  confiance: Anomaly['confiance'];
}

/** Métadonnées des règles — affichées et modifiables sur la page Règles. */
export const REGLES_META: RegleMeta[] = [
  { id: 'R01', nom: 'Preuve absente', description: 'Photo de retour indisponible dans Americana : le retour au store n’est pas prouvé → montant non remboursable.', confiance: 'REGLE' },
  { id: 'R02', nom: 'Pas de commande sur la photo', description: 'Photo consultée dans Americana : aucune commande visible → retour non prouvé.', confiance: 'REGLE' },
  { id: 'R03', nom: 'Commande à l’extérieur du store', description: 'Photo prise hors du store : la remise au store n’est pas établie.', confiance: 'REGLE' },
  { id: 'R04', nom: 'Introuvable dans SDM', description: 'Aucune commande SDM jumelle (téléphone + fenêtre J±N jours) après recherche élargie.', confiance: 'REGLE' },
  { id: 'R05', nom: 'SDM « Closed » malgré le retour', description: 'Glovo déclare RETURNED_TO_VENDOR mais la commande SDM est restée « Closed » au lieu de « Canceled ».', confiance: 'PROBABLE' },
  { id: 'R06', nom: 'Non-conforme sans réclamation', description: 'Preuve non conforme et aucune réclamation du store enregistrée.', confiance: 'A_VALIDER' },
  { id: 'R07', nom: 'Téléphone anormal', description: 'Numéro client à longueur anormale : appariement fragile. Correction automatique : normaliser le numéro.', confiance: 'A_VALIDER' },
  { id: 'R08', nom: 'Collision de clé', description: 'Même téléphone + même jour sur plusieurs retours : appariement ambigu (information seulement).', confiance: 'INFO' },
];

/** Lance les règles Americana ACTIVES (page Règles : params.regles_actives). */
export function runAllRules(rows: PavaRow[], params: PavaParams): Anomaly[] {
  const lignes = rows.filter((r) => !r.ligne_total);
  const actifs = params.regles_actives;
  const on = (id: string) => !actifs || actifs[id] !== false;
  return [
    ...(on('R01') ? r01(lignes) : []),
    ...(on('R02') ? r02(lignes) : []),
    ...(on('R03') ? r03(lignes) : []),
    ...(on('R04') ? r04(lignes, params) : []),
    ...(on('R05') ? r05(lignes) : []),
    ...(on('R06') ? r06(lignes) : []),
    ...(on('R07') ? r07(lignes) : []),
    ...(on('R08') ? r08(lignes) : []),
  ];
}
