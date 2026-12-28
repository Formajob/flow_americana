/**
 * Regroupement des anomalies pour le triage (Contrôle).
 * Au lieu d'une liste de milliers de lignes, on traite quelques GROUPES
 * (règle + raison) : une décision ou une correction vaut pour tout le groupe
 * ou pour une sélection de lignes.
 */

import type { Anomaly, Confiance, FixAction, PavaRow } from './types';

export interface DecisionLite {
  statut: string;
  commentaire: string;
}

export interface Groupe {
  cle: string;
  regle: string;
  raison: string;
  confiance: Confiance;
  info: boolean;
  items: Anomaly[];
  nbOuvertes: number;
  impactOuvert: number;
  fixables: number;
}

const ORDRE: Record<Confiance, number> = { REGLE: 0, PROBABLE: 1, A_VALIDER: 2, INFO: 3 };

/**
 * Ligne DÉJÀ DÉCIDÉE par Omar dans le fichier assemblé : preuve absente ou
 * non conforme → montant attendu 0 (non remboursable), sans validation à
 * redemander en Contrôle. Même précédence que `montantAttendu` :
 * conformité « Yes » prime sur une preuve « Indispo » incohérente.
 */
export function ligneDecideeOmar(l: { conformite?: string | null; preuve?: string | null }): boolean {
  if (l.conformite === 'No' || l.conformite === 'N/A') return true;
  return l.preuve === 'Indispo' && l.conformite !== 'Yes';
}

/**
 * Anomalie décidée d'office (traitée sans action en Contrôle) :
 * - R01/R02/R03 reflètent directement le verdict d'Omar (preuve) ;
 * - R04/R05 sur une ligne déjà décidée Omar : le montant est déjà à 0,
 *   l'écart SDM ne change rien à la décision monétaire.
 * R06 (réclamation à relancer) et R07 (téléphone) restent à traiter.
 */
export function estDecideeOmar(a: Anomaly): boolean {
  if (a.regle === 'R01' || a.regle === 'R02' || a.regle === 'R03') return true;
  if (a.regle === 'R04' || a.regle === 'R05') return ligneDecideeOmar(a);
  return false;
}

export function estTraitee(a: Anomaly, decisions: Record<string, DecisionLite>): boolean {
  if (estDecideeOmar(a)) return true;
  const d = decisions[a.id];
  return !!d && d.statut !== 'ouvert';
}

/** Anomalies sur lesquelles l'utilisateur doit agir (ni info, ni alerte globale, ni déjà traitée, ni décidée par Omar). */
export function aTraiter(anomalies: Anomaly[], decisions: Record<string, DecisionLite>): Anomaly[] {
  return anomalies.filter((a) => a.scope === 'ligne' && a.confiance !== 'INFO' && !estTraitee(a, decisions));
}

/**
 * Synthèse monétaire en 3 MASSES DISJOINTES (cartes du haut) — chaque ligne
 * est comptée une seule fois, dans exactement une masse :
 * ① `montantBienGere` : lignes ni décidées Omar ni en anomalie monétaire
 *    ouverte — montant ATTENDU (remboursable acquis).
 * ② `montantDecideOmar` : lignes décidées par Omar (preuve absente/non
 *    conforme → attendu 0) — montant DÉCLARÉ retenu, déjà non remboursable.
 * ③ `montantADecider` : lignes non décidées Omar avec anomalie monétaire
 *    ouverte (SDM Closed/introuvable sur une ligne conforme) — montant
 *    DÉCLARÉ distinct, en attente de décision Contrôle.
 * Identité : déclaré total = ① + ② + ③.
 */
export function syntheseMontants(lignes: PavaRow[], ouvertes: Anomaly[]) {
  const ids = new Set(ouvertes.filter((a) => a.impact !== 0).map((a) => a.ligne_id || a.id));
  let montantBienGere = 0;
  let montantDecideOmar = 0;
  let montantADecider = 0;
  let nbBienGerees = 0;
  let nbDecideOmar = 0;
  let nbADecider = 0;
  for (const l of lignes) {
    if (l.ligne_total) continue;
    const declare = l.paiement_pav ?? 0;
    if (ligneDecideeOmar(l)) {
      montantDecideOmar += declare;
      nbDecideOmar += 1;
    } else if (ids.has(l.ligne_id)) {
      montantADecider += declare;
      nbADecider += 1;
    } else {
      montantBienGere += l.montant_attendu ?? declare;
      nbBienGerees += 1;
    }
  }
  return { montantBienGere, montantDecideOmar, montantADecider, nbBienGerees, nbDecideOmar, nbADecider };
}

/** Nombre de LIGNES distinctes concernées (une ligne signalée par 2 règles ne compte qu'une fois). */
export function lignesDistinctes(anomalies: Anomaly[]): number {
  return new Set(anomalies.map((a) => a.ligne_id || a.id)).size;
}

export function grouper(anomalies: Anomaly[], decisions: Record<string, DecisionLite>): Groupe[] {
  const map = new Map<string, Groupe>();
  for (const a of anomalies) {
    let g = map.get(a.groupe);
    if (!g) {
      g = { cle: a.groupe, regle: a.regle, raison: a.raison, confiance: a.confiance, info: a.confiance === 'INFO' || a.scope === 'global', items: [], nbOuvertes: 0, impactOuvert: 0, fixables: 0 };
      map.set(a.groupe, g);
    }
    g.items.push(a);
    if (!estTraitee(a, decisions)) {
      g.nbOuvertes += 1;
      g.impactOuvert += a.impact;
      if (a.fix) g.fixables += 1;
    }
  }
  return [...map.values()].sort(
    (x, y) => Number(x.info) - Number(y.info) || ORDRE[x.confiance] - ORDRE[y.confiance] || Math.abs(y.impactOuvert) - Math.abs(x.impactOuvert) || y.items.length - x.items.length
  );
}

export function libelleFix(fix?: FixAction): string {
  if (!fix) return '';
  if (fix.type === 'montant' && fix.libelle) return fix.libelle;
  return fix.type === 'supprimer' ? 'Retirer la ligne' : `Mettre le montant à ${fix.valeur} $`;
}
