/**
 * « Price Plan » Americana — montant attendu d'une ligne.
 * Même place que dans PAVA (montantAttendu), autre métier :
 * pour un retour Glovo, le montant attendu est le montant **remboursable**
 * selon le contrôle d'Omar : conforme (preuve + conformité) → montant de la
 * commande ; non conforme ou sans preuve → 0 (à ne pas rembourser).
 * Fonction pure, testable. Paramètres éditables, jamais codés en dur.
 */

import type { PavaParams, PavaRow } from './types';

/** Montant unitaire attendu (= montant remboursable attendu ici). */
export function prixUnitaire(row: PavaRow): number | null {
  if (!row.verifiable) return null;
  if (row.paiement_pav === null || row.paiement_pav === undefined) return null;
  return row.paiement_pav;
}

export function montantAttendu(row: PavaRow): number | null {
  const base = prixUnitaire(row);
  if (base === null) return null;
  // Sans verdict de conformité exploitable, on garde le montant de la commande.
  if (row.conformite === 'Yes') return base;
  if (row.conformite === 'No' || row.conformite === 'N/A') return 0;
  if (row.preuve === 'Indispo') return 0;
  return base;
}
