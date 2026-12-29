'use client';

/**
 * Appariement Glovo ↔ SDM — Problème 1.
 * Croise les retours Glovo importés avec le référentiel SDM (extraction brute)
 * par téléphone + dates (fenêtre ±N jours, page Règles).
 * - Candidat unique : appariement automatique (dates exactes ou décalées).
 * - Plusieurs candidates, ou téléphone à un chiffre près : cas DOUTEUX,
 *   décision manuelle avec les preuves (date, téléphone, store, montant, statut).
 * - Aucune candidate : recherche manuelle par téléphone, ou introuvable confirmé.
 * Le lien choisi est écrit dans la meta de la ligne (sdm_statut/methode/sdm_ref) :
 * l'Analyse consomme ensuite les mêmes champs que le fichier assemblé d'Omar.
 */

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { getPavaState, subscribePava, setExtractionSdm, addImportedFile, corrigerLignesBulk, type CorrectionLigne, type ImportedFile, type PavaLigne } from '@/lib/pava-store';
import {
  indexerSdm, indexerSdmParJour, classerAppariement, rechercherSdmParTelephone, lignesSdmDepuisExcel,
  telephone9, joursDepuisISO, methodeDepuisJours, type CandidatSdm,
} from '@/lib/pava/appariement';
import { detecterFeuille, normaliserLigne, ligneDepuisRow } from '@/lib/pava/normalize';
import CarteChargement from '@/components/pava/CarteChargement';
import type { SdmRow } from '@/lib/pava/types';

const fmt = (n: number) => n.toLocaleString('fr-FR');
const cleCandidat = (s: SdmRow) => `${s.id}|${s.date || ''}|${s.tel}`;

function patchMeta(ligne: PavaLigne, patch: Record<string, string>): CorrectionLigne {
  return { id: ligne.id, patch: { meta: { ...(ligne.meta || {}), ...patch } } as Partial<PavaLigne> };
}

export default function AppariementPage() {
  const snap = useSyncExternalStore(subscribePava, getPavaState, getPavaState);
  const [message, setMessage] = useState('');
  const [chargement, setChargement] = useState(false);
  const [page, setPage] = useState(1);
  const [choix, setChoisir] = useState<Record<string, string>>({});
  const [saisiesTel, setSaisiesTel] = useState<Record<string, string>>({});
  const [resultatsRecherche, setResultatsRecherche] = useState<Record<string, SdmRow[]>>({});

  const fenetre = snap.params.fenetre_jours ?? 4;
  const indexSdm = useMemo(() => indexerSdm(snap.sdm), [snap.sdm]);
  const indexJours = useMemo(() => indexerSdmParJour(snap.sdm), [snap.sdm]);

  const analyses = useMemo(() => snap.lignes.map((l) => {
    const methode = l.meta?.methode || '';
    return {
      ligne: l,
      methode,
      res: methode || snap.sdm.length === 0 ? null : classerAppariement(l, snap.sdm, indexSdm, fenetre, indexJours),
    };
  }), [snap.lignes, snap.sdm, indexSdm, indexJours, fenetre]);

  const dejaLiees = analyses.filter((a) => a.methode).length;
  const autoPretes = analyses.filter((a) => !a.methode && (a.res?.categorie === 'certaine' || a.res?.categorie === 'probable'));
  const aTrancher = analyses.filter((a) => !a.methode && a.res && (a.res.categorie === 'douteuse' || a.res.categorie === 'introuvable'));
  const nbDouteuses = analyses.filter((a) => !a.methode && a.res?.categorie === 'douteuse').length;
  const nbIntrouvables = analyses.filter((a) => !a.methode && a.res?.categorie === 'introuvable').length;

  const PAR_PAGE = 8;
  const nbPages = Math.max(1, Math.ceil(aTrancher.length / PAR_PAGE));
  const pageAffichee = Math.min(page, nbPages);
  const visibles = aTrancher.slice((pageAffichee - 1) * PAR_PAGE, pageAffichee * PAR_PAGE);

  /**
   * Import d'un fichier d'extractions (Glovo et/ou SDM) DEPUIS cette page :
   * les retours Glovo (RETURNED_TO_VENDOR) sont ajoutés à la commande active
   * (dédoublonnage téléphone + date + montant), le référentiel SDM est
   * enregistré pour l'appariement. Même résultat qu'un import depuis la page
   * Importation, sans changer de commande.
   */
  const onFichierExtrait = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setChargement(true);
    setMessage('');
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      let rowsSdm: SdmRow[] = [];
      const nouvelles: PavaLigne[] = [];
      const feuillesImportees: string[] = [];
      const cleLigne = (tel: string, date: string, montant: number) => `${telephone9(tel)}|${date || ''}|${montant}`;
      const clesExistantes = new Set(snap.lignes.map((l) => cleLigne(l.meta?.telephone || '', l.meta?.date_compl || '', l.montantOrigine ?? -1)));
      let doublons = 0;
      let horsMois = 0;
      for (const nomFeuille of wb.SheetNames) {
        const brut = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nomFeuille], { header: 1, defval: '' });
        if (brut.length === 0) continue;
        let idxEntete = -1;
        for (let i = 0; i < Math.min(brut.length, 15); i++) {
          const cellules = brut[i].map((c) => String(c ?? '').toLowerCase().trim());
          if (cellules.includes('custphone') || cellules.includes('ordernumber') || cellules.includes('phone number') || cellules.includes('order amount')) { idxEntete = i; break; }
        }
        if (idxEntete < 0) continue;
        const entetes = brut[idxEntete].map((c, j) => String(c ?? '').trim() || `col_${j}`);
        const rows: Record<string, unknown>[] = [];
        for (let i = idxEntete + 1; i < brut.length; i++) {
          const r = brut[i];
          if (!r.some((c) => String(c ?? '').trim() !== '')) continue;
          rows.push(Object.fromEntries(entetes.map((h, j) => [h, r[j] ?? ''])));
        }
        if (rows.length === 0) continue;
        const detectee = detecterFeuille(nomFeuille, entetes, rows.slice(0, 50), f.name, false);
        if (detectee.extraction === 'sdm') {
          const r2 = lignesSdmDepuisExcel(rows);
          if (r2.length > 0) { rowsSdm = r2; feuillesImportees.push(`${nomFeuille} (SDM)`); }
          continue;
        }
        if (detectee.extraction === 'glovo') {
          const norms = rows.map((row, i) => normaliserLigne(row, detectee, idxEntete + 2 + i, snap.mois || ''));
          const comptes = new Map<string, number>();
          for (const n of norms) if (n.mois_compl) comptes.set(n.mois_compl, (comptes.get(n.mois_compl) || 0) + 1);
          const moisMaj = [...comptes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || snap.mois || '';
          const marqueur = Date.now();
          let compteur = 1;
          let ajouteesFeuille = 0;
          for (const n of norms) {
            if (n.ligne_total || n.statut !== 'RETURNED_TO_VENDOR') continue;
            if (moisMaj && n.mois_compl && n.mois_compl !== moisMaj) { horsMois++; continue; }
            const cle = cleLigne(n.telephone || '', n.date_compl || '', n.paiement_pav ?? -1);
            // Dédoublonnage UNIQUEMENT contre les lignes déjà en commande :
            // deux retours distincts du même fichier peuvent partager
            // téléphone + date + montant (même client, deux commandes le
            // même jour) et doivent tous être importés.
            if (clesExistantes.has(cle)) { doublons++; continue; }
            const id = `APP-${marqueur}-${String(compteur++).padStart(4, '0')}`;
            nouvelles.push(ligneDepuisRow(n, id, n.paiement_pav ?? undefined));
            ajouteesFeuille++;
          }
          if (ajouteesFeuille > 0) feuillesImportees.push(`${nomFeuille} (Glovo retours)`);
        }
      }
      if (nouvelles.length > 0) {
        const fichier: ImportedFile = {
          id: `f-${Date.now()}`, nom: f.name, date: new Date().toLocaleString('fr-FR'),
          feuilles: feuillesImportees, nbLignes: nouvelles.length, mois: snap.mois || '',
        };
        await addImportedFile(fichier, nouvelles);
      }
      if (rowsSdm.length > 0) await setExtractionSdm(rowsSdm);
      setPage(1);
      if (nouvelles.length === 0 && rowsSdm.length === 0) {
        setMessage('Aucune extraction Glovo (retours) ni SDM reconnue dans ce fichier. Choisissez le fichier des outils (feuilles Glovo / SDM), ou passez par la page Importation.');
      } else {
        setMessage(
          (nouvelles.length > 0 ? `${fmt(nouvelles.length)} retour(s) Glovo importé(s) dans la commande « ${snap.nomCommande} ». ` : '')
          + (rowsSdm.length > 0 ? `Extraction SDM enregistrée : ${fmt(rowsSdm.length)} commandes. ` : '')
          + (doublons > 0 ? `${fmt(doublons)} doublon(s) ignoré(s). ` : '')
          + (horsMois > 0 ? `${fmt(horsMois)} retour(s) d'un autre mois ignoré(s) (importez-les via Importation). ` : '')
          + 'Lancez l’appariement automatique ci-dessous, puis tranchez les cas douteux.',
        );
      }
    } catch {
      setMessage('Format de fichier non reconnu (.xlsx, .xls, .csv).');
    } finally {
      setChargement(false);
      e.target.value = '';
    }
  };

  /** Applique les appariements automatiques (candidate unique : exacte ou décalée). */
  const appliquerAuto = async () => {
    const items: CorrectionLigne[] = [];
    for (const a of autoPretes) {
      const c = a.res!.candidats[0];
      items.push(patchMeta(a.ligne, {
        sdm_statut: c.sdm.statut || 'Inconnu',
        methode: a.res!.methodeAuto || methodeDepuisJours(c.jours),
        sdm_ref: c.sdm.id,
      }));
    }
    if (items.length === 0) return;
    const ok = await corrigerLignesBulk(items);
    setMessage(ok ? `${fmt(items.length)} retour(s) apparié(s) automatiquement. Restent à trancher : les cas douteux et introuvables ci-dessous.` : 'Échec de l\'enregistrement — réessayez.');
  };

  const validerLien = async (ligne: PavaLigne, sdm: SdmRow, manuelle: boolean) => {
    const jourGlovo = joursDepuisISO(ligne.meta?.date_compl || ligne.dateCompl || null);
    const jours = jourGlovo !== null && sdm.jours !== null ? sdm.jours - jourGlovo : 0;
    const ok = await corrigerLignesBulk([patchMeta(ligne, {
      sdm_statut: sdm.statut || 'Inconnu',
      methode: manuelle ? 'Manuelle' : `Manuelle · ${methodeDepuisJours(jours)}`,
      sdm_ref: sdm.id,
    })]);
    if (ok) setMessage(`Lien validé pour la commande ${ligne.cleCom || ligne.compte} → SDM ${sdm.id} (${sdm.statut || 'statut inconnu'}).`);
  };

  const confirmerIntrouvable = async (ligne: PavaLigne) => {
    const ok = await corrigerLignesBulk([patchMeta(ligne, {
      sdm_statut: 'Introuvable',
      methode: 'Introuvable confirmée',
      sdm_ref: '',
    })]);
    if (ok) setMessage(`Commande ${ligne.cleCom || ligne.compte} confirmée introuvable dans SDM (aucune jumelle retenue).`);
  };

  const lancerRecherche = (ligne: PavaLigne) => {
    const saisie = saisiesTel[ligne.id] ?? ligne.meta?.telephone ?? '';
    const jourGlovo = joursDepuisISO(ligne.meta?.date_compl || ligne.dateCompl || null);
    setResultatsRecherche((r) => ({ ...r, [ligne.id]: rechercherSdmParTelephone(snap.sdm, saisie, jourGlovo) }));
  };

  const tableauCandidats = (ligne: PavaLigne, candidats: CandidatSdm[], recherches: SdmRow[]) => {
    const jourGlovo = joursDepuisISO(ligne.meta?.date_compl || ligne.dateCompl || null);
    const telLigne = telephone9(ligne.meta?.telephone || '');
    const lignesTab: Array<{ sdm: SdmRow; jours: number | null; telIdentique: boolean; manuelle: boolean }> = [
      ...candidats.map((c) => ({ sdm: c.sdm, jours: c.jours, telIdentique: c.telIdentique, manuelle: false })),
      ...recherches.filter((s) => !candidats.some((c) => cleCandidat(c.sdm) === cleCandidat(s)))
        .map((s) => ({ sdm: s, jours: jourGlovo !== null && s.jours !== null ? s.jours - jourGlovo : null, telIdentique: s.tel === telLigne, manuelle: true })),
    ];
    if (lignesTab.length === 0) return <p className="g-card-sub">Aucune candidate dans la fenêtre ±{fenetre} jours. Élargissez la recherche par téléphone ci-dessous, ou confirmez l'introuvable.</p>;
    return (
      <div className="g-table-wrap">
        <table className="g-table">
          <thead>
            <tr><th>Choisir</th><th>Commande SDM / store</th><th>Date SDM (écart)</th><th>Téléphone SDM</th><th>Statut SDM</th><th style={{ textAlign: 'right' }}>Total SDM</th></tr>
          </thead>
          <tbody>
            {lignesTab.map(({ sdm, jours, telIdentique, manuelle }) => (
              <tr key={cleCandidat(sdm) + (manuelle ? '|rech' : '')}>
                <td>
                  <input
                    type="radio"
                    name={`cand-${ligne.id}`}
                    checked={choix[ligne.id] === `${cleCandidat(sdm)}|${manuelle ? 'rech' : 'auto'}`}
                    onChange={() => setChoisir((ch) => ({ ...ch, [ligne.id]: `${cleCandidat(sdm)}|${manuelle ? 'rech' : 'auto'}` }))}
                    aria-label={`Choisir la commande SDM ${sdm.id}`}
                  />
                </td>
                <td><b>{sdm.id}</b><div style={{ fontSize: 11, color: 'var(--g-muted)' }}>{sdm.store || '—'}{manuelle ? ' · recherche manuelle' : ''}</div></td>
                <td>{sdm.date || '—'}{jours !== null ? <div style={{ fontSize: 11, color: 'var(--g-muted)' }}>écart {jours > 0 ? `J+${jours}` : jours < 0 ? `J${jours}` : 'J0'}</div> : null}</td>
                <td>{sdm.tel || '—'}{!telIdentique && telLigne ? <div style={{ fontSize: 11, color: 'var(--g-bad)' }}>diffère du Glovo ({telLigne})</div> : null}</td>
                <td>{sdm.statut || '—'}</td>
                <td style={{ textAlign: 'right' }}>{sdm.total !== null ? `${fmt(sdm.total)} MAD` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const trouverSdmChoisi = (ligne: PavaLigne, candidats: CandidatSdm[]): { sdm: SdmRow; manuelle: boolean } | null => {
    const val = choix[ligne.id];
    if (!val) return null;
    const [cle, source] = [val.slice(0, val.lastIndexOf('|')), val.slice(val.lastIndexOf('|') + 1)];
    if (source === 'rech') {
      const sdm = (resultatsRecherche[ligne.id] || []).find((s) => cleCandidat(s) === cle);
      return sdm ? { sdm, manuelle: true } : null;
    }
    const c = candidats.find((x) => cleCandidat(x.sdm) === cle);
    return c ? { sdm: c.sdm, manuelle: false } : null;
  };

  return (
    <>
      <header className="g-top g-rise">
        <div>
          <div className="g-kicker"><i /> KFC · Americana — Problème 1</div>
          <h1>Appariement Glovo ↔ SDM</h1>
          <p className="g-lead">
            Commande « {snap.nomCommande} » · rapprochement par téléphone + dates (fenêtre ±{fenetre} jours, réglable en page Règles).
            Les candidates uniques sont appariées automatiquement ; les cas douteux se tranchent ici, avec les preuves.
          </p>
        </div>
        <div className="g-tools">
          <label className="g-btn g-btn--ghost" style={{ cursor: 'pointer' }}>
            {chargement ? 'Import…' : 'Importer le fichier (Glovo + SDM)'}
            <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { void onFichierExtrait(e); }} />
          </label>
          <Link className="g-btn" href="/admin/preuves">Passer aux Preuves</Link>
        </div>
      </header>

      {message && <div className="g-card g-glass"><p style={{ fontSize: 13 }}>{message}</p></div>}
      {snap.enChargement && <CarteChargement titre="Chargement de l'appariement…" texte="Les retours Glovo et le référentiel SDM sont récupérés, puis rapprochés par téléphone et dates." />}

      <section className="g-kpis">
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /></div><b className="g-value g-num">{fmt(snap.lignes.length)}</b><span className="g-label">Retours Glovo importés</span></article>
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /></div><b className="g-value g-num">{fmt(snap.sdm.length)}</b><span className="g-label">Commandes SDM (référentiel)</span></article>
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /><span className="g-delta is-ok">{fmt(autoPretes.length)} automatiques prêtes</span></div><b className="g-value g-num">{fmt(dejaLiees)}</b><span className="g-label">Déjà appariées / confirmées</span></article>
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /><span className="g-delta is-warn">{fmt(nbDouteuses)} douteuses · {fmt(nbIntrouvables)} introuvables</span></div><b className="g-value g-num" style={{ color: aTrancher.length ? 'var(--g-bad)' : undefined }}>{fmt(aTrancher.length)}</b><span className="g-label">À trancher</span></article>
      </section>

      {snap.lignes.length === 0 ? (
        <div className="g-card g-glass g-rise" style={{ padding: 16 }}>
          <p className="g-empty" style={{ marginTop: 0 }}>
            Aucun retour Glovo dans cette commande.
            {snap.sdm.length > 0 && <> Le référentiel SDM est pourtant chargé ({fmt(snap.sdm.length)} commandes) : seule l’extraction Glovo manque.</>}
            {' '}Importez le fichier des outils ci-dessous (feuilles Glovo + SDM) : les retours RETURNED_TO_VENDOR seront ajoutés à cette commande et appariés ici — ou <Link href="/admin/importation">passez par Importation</Link> (avec aperçu « retours retenus » avant confirmation).
            {snap.sdm.length > 0 && <> Si ce fichier avait déjà été importé avant la correction du 26/12, <b>réimportez-le</b> : l’ancien import (données locales) ne contient pas les retours Glovo.</>}
          </p>
          <label className="g-btn" style={{ cursor: 'pointer', display: 'inline-block', marginTop: 10 }}>
            {chargement ? 'Import…' : 'Importer le fichier Glovo + SDM ici'}
            <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { void onFichierExtrait(e); }} />
          </label>
        </div>
      ) : snap.sdm.length === 0 ? (
        <section className="g-card g-glass g-rise">
          <div className="g-card-head"><div>
            <h3 className="g-card-title">Référentiel SDM manquant</h3>
            <p className="g-card-sub">Importez l’extraction Americana/SDM (bouton ci-dessus, ou feuille SDM dans le même fichier que Glovo lors de l’importation) pour lancer le rapprochement. Sans SDM, aucun appariement n’est possible.</p>
          </div></div>
        </section>
      ) : (
        <>
          <section className="g-card g-glass g-rise">
            <div className="g-card-head">
              <div>
                <h3 className="g-card-title">Appariement automatique</h3>
                <p className="g-card-sub">
                  {fmt(autoPretes.length)} retour(s) ont une candidate SDM unique (téléphone identique, date dans ±{fenetre} jours) :
                  ils seront liés avec la méthode « Exacte » ou « J±n ». Toutes les autres situations restent ci-dessous, à trancher.
                </p>
              </div>
              <button type="button" className="g-btn" disabled={autoPretes.length === 0} onClick={() => { void appliquerAuto(); }}>
                Appliquer l’appariement automatique ({fmt(autoPretes.length)})
              </button>
            </div>
            <div className="g-card-foot">
              <span>Convention reprise du fichier d’Omar : clé = date + téléphone ; recherche élargie ±{fenetre} jours.</span>
              <span>{fmt(dejaLiees)} déjà traitées</span>
            </div>
          </section>

          {aTrancher.length === 0 ? (
            <p className="g-empty">Tout est apparié ou confirmé. <Link href="/admin/preuves">Passez à la saisie des Preuves</Link>.</p>
          ) : (
            <>
              <section className="g-card g-glass g-rise">
                <div className="g-card-head">
                  <div>
                    <h3 className="g-card-title">Cas à trancher ({fmt(aTrancher.length)})</h3>
                    <p className="g-card-sub">
                      Douteuses = plusieurs candidates SDM, ou téléphone à un chiffre près de la commande Glovo.
                      Pour chaque ligne : choisissez la candidate SDM qui correspond (preuves ci-dessous), cherchez manuellement par téléphone, ou confirmez l’introuvable.
                    </p>
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 14 }}>
                  {visibles.map(({ ligne, res }) => {
                    const candidats = res?.candidats || [];
                    const choisi = trouverSdmChoisi(ligne, candidats);
                    return (
                      <article key={ligne.id} className="g-card g-glass">
                        <div className="g-card-head">
                          <div>
                            <h3 className="g-card-title">
                              {ligne.cleCom || ligne.compte || '—'} · {ligne.produit || '—'}{' '}
                              <span className={`g-badge ${res?.categorie === 'douteuse' ? 'is-warn' : 'is-muted'}`}><i className="g-dot" />{res?.categorie === 'douteuse' ? 'Douteuse' : 'Introuvable ?'}</span>
                            </h3>
                            <p className="g-card-sub">
                              Glovo : {ligne.meta?.date_compl || ligne.dateCompl || '—'} · tél. {ligne.meta?.telephone || '—'} · {ligne.montantOrigine != null ? `${fmt(ligne.montantOrigine)} MAD` : '—'} · motif retour : {ligne.desc || ligne.meta?.raison || '—'}
                            </p>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button type="button" className="g-btn g-btn--sm" disabled={!choisi} onClick={() => { if (choisi) void validerLien(ligne, choisi.sdm, choisi.manuelle); }}>
                              Valider le lien{choisi ? ` → ${choisi.sdm.id}` : ''}
                            </button>
                            <button type="button" className="g-btn g-btn--ghost g-btn--sm" onClick={() => { void confirmerIntrouvable(ligne); }}>
                              Aucune — introuvable confirmé
                            </button>
                          </div>
                        </div>
                        {tableauCandidats(ligne, candidats, resultatsRecherche[ligne.id] || [])}
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
                          <input
                            className="g-input"
                            style={{ maxWidth: 220 }}
                            placeholder="Téléphone à rechercher (9 chiffres)"
                            value={saisiesTel[ligne.id] ?? ligne.meta?.telephone ?? ''}
                            onChange={(e) => setSaisiesTel((s) => ({ ...s, [ligne.id]: e.target.value }))}
                          />
                          <button type="button" className="g-btn g-btn--ghost g-btn--sm" onClick={() => lancerRecherche(ligne)}>Rechercher dans SDM</button>
                          <span style={{ fontSize: 12, color: 'var(--g-muted)' }}>La recherche manuelle ignore la fenêtre de dates : vérifiez la date affichée avant de lier.</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
                <div className="g-pager">
                  <b>{fmt(aTrancher.length)} cas · page {pageAffichee} / {nbPages}</b>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="g-btn g-btn--ghost g-btn--sm" disabled={pageAffichee <= 1} onClick={() => setPage(pageAffichee - 1)}>‹</button>
                    <button type="button" className="g-btn g-btn--ghost g-btn--sm" disabled={pageAffichee >= nbPages} onClick={() => setPage(pageAffichee + 1)}>›</button>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </>
  );
}
