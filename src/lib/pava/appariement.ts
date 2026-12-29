/**
 * Appariement Glovo ↔ SDM — Problème 1 (version 1+2).
 *
 * Principe (celui du fichier assemblé d'Omar, automatisé) :
 * la clé d'une commande = date + téléphone client normalisé (9 chiffres).
 * Pour chaque retour Glovo, on cherche les commandes SDM de même téléphone
 * dans une fenêtre de ±N jours (paramètre `fenetre_jours`, défaut 4) :
 * - 1 candidate exacte (même téléphone) : appariement automatique
 *   (méthode « Exacte » à J0, « J+1 »/« J-1 »… sinon) ;
 * - plusieurs candidates exactes, ou aucune exacte mais un téléphone
 *   quasi identique (1 chiffre différent — erreur de saisie fréquente) :
 *   cas DOUTEUX, affichés avec leurs preuves pour décision manuelle ;
 * - aucune candidate même approchante : introuvable (à confirmer, ou à
 *   chercher manuellement par téléphone).
 * Code déterministe, jamais de LLM. Le résultat est écrit dans la meta de
 * la ligne (`sdm_statut`, `methode`, `sdm_ref`) : l'Analyse (Problème 2)
 * consomme ensuite exactement les mêmes champs que le fichier assemblé.
 */

import type { PavaLigne } from '@/lib/pava-store';
import type { SdmRow } from './types';
import { dateIso } from './normalize';

/** Téléphone normalisé à 9 chiffres (retire 212 / 0 initial), '' si inexploitable. */
export function telephone9(brut: unknown): string {
  let d = String(brut ?? '').replace(/\D/g, '');
  if (d.startsWith('212')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  return d;
}

/** Jour entier (jours UTC) d'une date ISO yyyy-mm-dd, null si invalide. */
export function joursDepuisISO(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}

/** Distance entre deux téléphones normalisés (positions différentes + écart de longueur). */
export function distanceTelephone(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let d = Math.abs(a.length - b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d += 1;
  return d;
}

/** Libellé de méthode d'appariement pour un écart de jours (convention Omar). */
export function methodeDepuisJours(jours: number): string {
  if (jours === 0) return 'Exacte';
  return jours > 0 ? `J+${jours}` : `J${jours}`;
}

export interface CandidatSdm {
  sdm: SdmRow;
  /** Écart de date SDM − Glovo en jours. */
  jours: number;
  /** True si téléphone strictement identique (9 chiffres). */
  telIdentique: boolean;
  /** Distance téléphone (0 = identique, 1 = un chiffre différent…). */
  distance: number;
}

export type CategorieAppariement = 'certaine' | 'probable' | 'douteuse' | 'introuvable';

export interface ResultatAppariement {
  categorie: CategorieAppariement;
  candidats: CandidatSdm[];
  /** Méthode automatique si certaine/probable. */
  methodeAuto?: string;
}

/** Index du référentiel SDM par téléphone normalisé (une fois pour toutes les lignes). */
export function indexerSdm(sdm: SdmRow[]): Map<string, SdmRow[]> {
  const index = new Map<string, SdmRow[]>();
  for (const r of sdm) {
    if (!r.tel) continue;
    const liste = index.get(r.tel);
    if (liste) liste.push(r);
    else index.set(r.tel, [r]);
  }
  return index;
}

/** Index du référentiel SDM par jour entier (recherche floue limitée à la fenêtre). */
export function indexerSdmParJour(sdm: SdmRow[]): Map<number, SdmRow[]> {
  const index = new Map<number, SdmRow[]>();
  for (const r of sdm) {
    if (r.jours === null) continue;
    const liste = index.get(r.jours);
    if (liste) liste.push(r);
    else index.set(r.jours, [r]);
  }
  return index;
}

function indicerCandidats(
  ligne: PavaLigne,
  rangees: SdmRow[],
  tel9: string,
  jourGlovo: number | null,
  fenetre: number,
  montantGlovo: number | null,
): CandidatSdm[] {
  const out: CandidatSdm[] = [];
  for (const sdm of rangees) {
    if (sdm.jours === null || jourGlovo === null) continue;
    const jours = sdm.jours - jourGlovo;
    if (Math.abs(jours) > fenetre) continue;
    const distance = distanceTelephone(tel9, sdm.tel);
    out.push({ sdm, jours, telIdentique: distance === 0, distance });
  }
  // Tri preuve : téléphone identique d'abord, plus proche en date, écart de montant proche.
  out.sort((x, y) => {
    if (x.distance !== y.distance) return x.distance - y.distance;
    if (Math.abs(x.jours) !== Math.abs(y.jours)) return Math.abs(x.jours) - Math.abs(y.jours);
    const ex = montantGlovo !== null && x.sdm.total !== null ? Math.abs(x.sdm.total - montantGlovo) : 0;
    const ey = montantGlovo !== null && y.sdm.total !== null ? Math.abs(y.sdm.total - montantGlovo) : 0;
    return ex - ey;
  });
  return out;
}

/**
 * Classe l'appariement d'un retour Glovo contre le référentiel SDM.
 * `index` = téléphone → lignes SDM (voir `indexerSdm`).
 */
export function classerAppariement(
  ligne: PavaLigne,
  sdm: SdmRow[],
  index: Map<string, SdmRow[]>,
  fenetre: number,
  indexJours?: Map<number, SdmRow[]>,
): ResultatAppariement {
  const tel9 = telephone9(ligne.meta?.telephone || '');
  const jourGlovo = joursDepuisISO(ligne.meta?.date_compl || ligne.dateCompl || null);
  const montant = ligne.montantOrigine ?? null;

  const exactes = tel9 ? indicerCandidats(ligne, index.get(tel9) || [], tel9, jourGlovo, fenetre, montant) : [];
  if (exactes.length === 1) {
    const c = exactes[0];
    return {
      categorie: c.jours === 0 ? 'certaine' : 'probable',
      candidats: exactes,
      methodeAuto: methodeDepuisJours(c.jours),
    };
  }
  if (exactes.length > 1) {
    // Plusieurs candidates mais une seule à J0 : convention Omar « Exact » —
    // l'appariement exact prime sur les décalées, pas de doute à trancher.
    const j0 = exactes.filter((c) => c.jours === 0);
    if (j0.length === 1) {
      return { categorie: 'certaine', candidats: exactes, methodeAuto: 'Exacte' };
    }
    return { categorie: 'douteuse', candidats: exactes };
  }

  // Aucun téléphone identique : chercher un quasi-identique (1 chiffre différent)
  // dans la fenêtre — typique erreur de saisie côté store/client.
  if (tel9 && jourGlovo !== null) {
    const quasi: CandidatSdm[] = [];
    // Fenêtre seule (via l'index par jour si fourni) : jamais de scan complet du référentiel.
    const pool: SdmRow[] = [];
    if (indexJours) {
      for (let j = jourGlovo - fenetre; j <= jourGlovo + fenetre; j++) {
        const rangees = indexJours.get(j);
        if (rangees) pool.push(...rangees);
      }
    } else {
      pool.push(...sdm);
    }
    for (const rangee of pool) {
      if (!rangee.tel || rangee.jours === null) continue;
      const jours = rangee.jours - jourGlovo;
      if (Math.abs(jours) > fenetre) continue;
      if (distanceTelephone(tel9, rangee.tel) === 1) {
        quasi.push({ sdm: rangee, jours, telIdentique: false, distance: 1 });
      }
    }
    quasi.sort((x, y) => Math.abs(x.jours) - Math.abs(y.jours));
    if (quasi.length > 0) return { categorie: 'douteuse', candidats: quasi };
  }

  return { categorie: 'introuvable', candidats: [] };
}

/** Recherche manuelle par téléphone (contient les chiffres saisis, date la plus proche d'abord). */
export function rechercherSdmParTelephone(sdm: SdmRow[], saisie: string, jourGlovo: number | null, limite = 12): SdmRow[] {
  const chiffres = telephone9(saisie) || String(saisie ?? '').replace(/\D/g, '');
  if (chiffres.length < 5) return [];
  const trouvees = sdm.filter((r) => r.tel && r.tel.includes(chiffres));
  trouvees.sort((x, y) => {
    const dx = jourGlovo !== null && x.jours !== null ? Math.abs(x.jours - jourGlovo) : 9999;
    const dy = jourGlovo !== null && y.jours !== null ? Math.abs(y.jours - jourGlovo) : 9999;
    return dx - dy;
  });
  return trouvees.slice(0, limite);
}

/** Convertit les lignes d'une extraction SDM (objets colonne → valeur) en référentiel. */
export function lignesSdmDepuisExcel(rows: Record<string, unknown>[]): SdmRow[] {
  const normKey = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const out: SdmRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const brute = rows[i];
    const index = new Map<string, string>();
    for (const k of Object.keys(brute)) index.set(normKey(k), k);
    const get = (...noms: string[]) => {
      for (const n of noms) {
        const cle = index.get(normKey(n));
        if (cle !== undefined) return brute[cle];
      }
      return '';
    };
    const str = (v: unknown) => String(v ?? '').trim().replace(/\.0$/, '');
    const num = (v: unknown): number | null => {
      if (v === null || v === undefined || String(v).trim() === '') return null;
      const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };
    const tel = telephone9(get('CustPhone', 'phone number', 'telephone', 'Téléphone'));
    const date = dateIso(get('DateCreated', 'Date')) || dateIso(get('Date'));
    const id = str(get('ID')) || str(get('OrderNumber')) || str(get('Cles')) || `SDM-${i + 1}`;
    const statutBrut = str(get('OrderStatus'));
    const statut = statutBrut
      || (String(get('DateCanceled') ?? '').trim() ? 'Canceled' : String(get('DateClosed') ?? '').trim() ? 'Closed' : '');
    if (!tel && !date && !str(get('StoreName'))) continue;
    out.push({
      id,
      cle: str(get('Cles')),
      date,
      jours: joursDepuisISO(date),
      tel,
      store: str(get('StoreName')),
      statut,
      total: num(get('Total', 'GrossTotal')),
    });
  }
  return out;
}
