'use client';

/**
 * Analyse Flow Americana · KFC — vue d'ensemble du recalcul et des anomalies (moteur R01–R08).
 * Le traitement détaillé (corriger / ignorer) se fait en Contrôle, par groupes.
 * Ici : totaux, répartition par règle et par famille, export Excel complet.
 */

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import CarteChargement from '@/components/pava/CarteChargement';
import { getPavaState, subscribePava, setActiveCommande, addHistorique, addVersion, setEtapeCommande } from '@/lib/pava-store';
import { runEngine, depuisDemo, historiqueVersRows } from '@/lib/pava/engine';
import { aTraiter, estDecideeOmar, estTraitee, grouper, lignesDistinctes, syntheseMontants } from '@/lib/pava/groupes';

export default function AnalysePage() {
  const snap = useSyncExternalStore(subscribePava, getPavaState, getPavaState);
  const [exportEnCours, setExportEnCours] = useState(false);
  // Vue « En cours » par défaut : seules les incohérences NON traitées en Contrôle.
  // La vue « Toutes » les affiche avec leur statut (traitées / partiellement).
  const [vue, setVue] = useState<'cours' | 'toutes'>('cours');

  const lignesNorm = useMemo(
    () => depuisDemo(snap.lignes as unknown as Array<Record<string, unknown>>, snap.mois),
    [snap.lignes, snap.mois]
  );
  // Historique des autres commandes (endpoint /renouvellements) → règle R03.
  const refsMoteur = useMemo(
    () => ({ historique: historiqueVersRows(snap.renouvellements) }),
    [snap.renouvellements]
  );
  const resultat = useMemo(() => runEngine(lignesNorm, snap.params, refsMoteur), [lignesNorm, snap.params, refsMoteur]);
  const ouvertes = useMemo(() => aTraiter(resultat.anomalies, snap.decisions), [resultat.anomalies, snap.decisions]);
  const groupes = useMemo(() => grouper(resultat.anomalies, snap.decisions), [resultat.anomalies, snap.decisions]);
  const groupesAffiches = useMemo(
    () => (vue === 'cours' ? groupes.filter((g) => g.nbOuvertes > 0) : groupes),
    [groupes, vue]
  );
  const nbGroupesTraites = groupes.filter((g) => g.nbOuvertes === 0).length;
  const synthese = useMemo(() => syntheseMontants(resultat.lignes, ouvertes), [resultat.lignes, ouvertes]);

  const parFamille = useMemo(() => {
    const ko = new Map<string, Set<string>>();
    for (const a of ouvertes) {
      const s = ko.get(a.famille) || new Set<string>();
      s.add(a.ligne_id);
      ko.set(a.famille, s);
    }
    const total = new Map<string, number>();
    for (const l of resultat.lignes) total.set(l.famille, (total.get(l.famille) || 0) + 1);
    return [...total.entries()].sort((a, b) => b[1] - a[1]).map(([f, n]) => ({ f, n, ko: ko.get(f)?.size || 0 }));
  }, [resultat.lignes, ouvertes]);

  const exporter = async () => {
    setExportEnCours(true);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
        ['Période', snap.mois],
        ['Total déclaré (Glovo)', resultat.totalFacture],
        ['Remboursement attendu', resultat.totalRecalcule],
        ['Impact net (anomalies)', resultat.impactNet],
        ['Lignes à traiter', lignesDistinctes(ouvertes)],
        ['Anomalies', resultat.anomalies.length],
        ...Object.entries(resultat.parRegle).map(([r, n]) => [r, n]),
      ]), 'Synthèse');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resultat.anomalies.map((a) => ({
        Réf: a.id, Règle: a.regle, Feuille: a.feuille, 'Ligne Excel': a.ligne_excel, CLE_COM: a.cle_com, NO_CLI: a.no_cli,
        Store: a.nom_client || '', Raison: a.raison, Explication: a.explication, Solution: a.solution, 'Impact (MAD)': a.impact,
        Confiance: a.confiance, Statut: estDecideeOmar(a) ? 'Décidé Omar' : snap.decisions[a.id]?.statut || 'ouvert', Commentaire: snap.decisions[a.id]?.commentaire || '',
      }))), 'Anomalies');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resultat.lignes.map((l) => ({
        Période: l.periode, Feuille: l.feuille, 'Ligne Excel': l.ligne_excel, 'Commande Glovo': l.cle_com, NO_CLI: l.no_cli,
        Store: l.nom_client, Famille: l.famille, 'Motif retour': l.raison, Preuve: l.preuve || '', 'Conformité': l.conformite || '',
        'Statut SDM': l.sdm_statut || '', 'Réclamation': l.reclamation || '', 'Méthode': l.methode || '',
        'Déclaré (MAD)': l.paiement_pav, Attendu: l.montant_attendu, Écart: l.ecart,
      }))), 'Lignes recalculées');
      const nomFichier = (snap.nomCommande || `controle-retours-${snap.mois}`).replace(/[\\/:*?"<>|]/g, '_');
      XLSX.writeFile(wb, `${nomFichier}.xlsx`);
      void addVersion('analyse', `${nomFichier}.xlsx`, resultat.lignes.length, resultat.totalRecalcule);
    } finally {
      setExportEnCours(false);
    }
  };

  const fmt = (n: number) => n.toLocaleString('fr-FR');

  return (
    <>
      <header className="g-top g-rise">
        <div>
          <div className="g-kicker"><i /> KFC · Americana</div>
          <h1>Analyse</h1>
          <p className="g-lead">Commande « {snap.nomCommande} » · {snap.commandes.find((c) => c.id === snap.activeCommandeId)?.statut === 'validee' ? 'Validée' : 'En cours'} · {fmt(resultat.lignes.length)} retours.</p>
        </div>
        <div className="g-tools">
          <select className="g-chip" aria-label="Commande" value={snap.activeCommandeId} onChange={(e) => setActiveCommande(e.target.value)}>
            {snap.commandes.map((c) => <option key={c.id} value={c.id}>{c.nom} · {c.statut === 'validee' ? 'Validée' : c.statut === 'valide_admin' ? 'Validée Admin' : 'En cours'}</option>)}
          </select>
          <button type="button" className="g-btn g-btn--ghost" disabled={exportEnCours} onClick={() => { void addHistorique('Analyse exportée'); void setEtapeCommande('analyse'); void exporter(); }}>
            {exportEnCours ? 'Génération…' : 'Exporter xlsx'}
          </button>
          <Link className="g-btn" href="/admin/controle">Traiter les anomalies</Link>
        </div>
      </header>

      {snap.enChargement ? (
        <CarteChargement titre="Analyse en cours — chargement des lignes…" texte="Les lignes de la commande sont récupérées, puis recalculées par le moteur." />
      ) : (
        <>
          <section className="g-kpis">
            <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /></div><b className="g-value g-num">{fmt(resultat.totalFacture)} MAD</b><span className="g-label">Total déclaré (Glovo)</span></article>
            <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /><span className="g-delta is-ok">{fmt(synthese.nbBienGerees)} lignes</span></div><b className="g-value g-num">{fmt(synthese.montantBienGere)} MAD</b><span className="g-label">Commandes bien gérées (remboursables)</span></article>
            <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /><span className="g-delta">{fmt(synthese.nbDecideOmar)} lignes</span></div><b className="g-value g-num">{fmt(synthese.montantDecideOmar)} MAD</b><span className="g-label">Décidés par Omar (non remboursables)</span></article>
            <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /><span className="g-delta is-warn">{fmt(synthese.nbADecider)} lignes</span></div><b className="g-value g-num" style={{ color: synthese.montantADecider !== 0 ? 'var(--g-bad)' : 'var(--g-ok)' }}>{fmt(synthese.montantADecider)} MAD</b><span className="g-label">À décider (anomalie SDM)</span></article>
          </section>

          <section className="g-card g-glass g-rise">
            <div className="g-card-head">
              <div>
                <h3 className="g-card-title">Anomalies par groupe</h3>
                <p className="g-card-sub">
                  Vue « En cours » : uniquement ce qui reste à traiter (après traitement en Contrôle, les groupes quittent cette vue).
                  Basculez sur « Toutes » pour revoir aussi les groupes traités, avec leur statut.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className={`g-btn g-btn--sm ${vue === 'cours' ? '' : 'g-btn--ghost'}`} onClick={() => setVue('cours')}>
                  En cours · {groupes.filter((g) => g.nbOuvertes > 0).length}
                </button>
                <button type="button" className={`g-btn g-btn--sm ${vue === 'toutes' ? '' : 'g-btn--ghost'}`} onClick={() => setVue('toutes')}>
                  Toutes · {groupes.length}
                </button>
              </div>
            </div>
            {groupes.length === 0 ? (
              <p className="g-empty">Aucune anomalie détectée.</p>
            ) : groupesAffiches.length === 0 ? (
              <p className="g-empty">
                ✓ Toutes les anomalies sont traitées ({nbGroupesTraites} groupe(s) résolu(s) en Contrôle).
                Affichez « Toutes » pour l&apos;historique.
              </p>
            ) : (
              <div className="g-table-wrap">
                <table className="g-table">
                  <thead>
                    <tr>
                      <th>Règle</th>
                      <th>Raison</th>
                      <th>Confiance</th>
                      {vue === 'toutes' && <th>Statut</th>}
                      <th style={{ textAlign: 'right' }}>{vue === 'cours' ? 'Lignes en cours' : 'Lignes'}</th>
                      {vue === 'toutes' && <th style={{ textAlign: 'right' }}>Traitées</th>}
                      <th style={{ textAlign: 'right' }}>Montant en anomalie</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupesAffiches.map((g) => {
                      const traitees = g.items.length - g.nbOuvertes;
                      const statut = g.nbOuvertes === 0 ? 'Traité' : traitees > 0 ? 'Partiel' : 'En cours';
                      return (
                        <tr key={g.cle} style={vue === 'toutes' && g.nbOuvertes === 0 ? { opacity: 0.6 } : undefined}>
                          <td><span className="g-ref">{g.regle}</span></td>
                          <td><b>{g.raison}</b></td>
                          <td><span className={`g-badge ${g.confiance === 'REGLE' ? 'is-ok' : g.confiance === 'PROBABLE' ? 'is-info' : g.confiance === 'A_VALIDER' ? 'is-warn' : 'is-muted'}`}><i className="g-dot" />{g.confiance}</span></td>
                          {vue === 'toutes' && (
                            <td>
                              <span className={`g-badge ${statut === 'Traité' ? 'is-ok' : statut === 'Partiel' ? 'is-warn' : 'is-info'}`}>
                                <i className="g-dot" />{statut}
                              </span>
                            </td>
                          )}
                          <td style={{ textAlign: 'right' }}>{fmt(vue === 'cours' ? g.nbOuvertes : g.items.length)}</td>
                          {vue === 'toutes' && <td style={{ textAlign: 'right' }}>{fmt(traitees)}</td>}
                          <td style={{ textAlign: 'right' }}>{g.info ? '—' : `${fmt(Math.abs(g.impactOuvert))} MAD`}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="g-card g-glass g-rise">
            <div className="g-card-head">
              <div>
                <h3 className="g-card-title">Familles · conformes / à traiter</h3>
                <p className="g-card-sub">Nombre de retours par famille de verdicts (PREUVE / CONFORMITE / SDM / RETOUR).</p>
              </div>
            </div>
            <div className="g-table-wrap">
              <table className="g-table">
                <thead><tr><th>Famille</th><th style={{ textAlign: 'right' }}>Conformes</th><th style={{ textAlign: 'right' }}>À traiter</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                <tbody>
                  {parFamille.map((x) => (
                    <tr key={x.f}><td><b>{x.f}</b></td><td style={{ textAlign: 'right' }}>{fmt(x.n - x.ko)}</td><td style={{ textAlign: 'right' }}>{fmt(x.ko)}</td><td style={{ textAlign: 'right' }}>{fmt(x.n)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="g-card-foot"><span>{fmt(resultat.lignes.length)} retours</span><span>Détail et corrections : page Contrôle</span></div>
          </section>
        </>
      )}
    </>
  );
}
