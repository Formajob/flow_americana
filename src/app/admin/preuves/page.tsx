'use client';

/**
 * Preuves — saisie manuelle d'Omar (Problème 2, capture).
 * Pour chaque retour Glovo : la photo de retour dans Americana est-elle
 * présente (Dispo/Indispo) ? Est-elle conforme (Yes/No/N-A) ? Si non,
 * commentaire obligatoire (motif). L'id de réclamation du store peut être
 * noté. Les verdicts remplacent ceux du fichier assemblé : l'Analyse
 * (3 masses, règles R01–R06) les consomme tels quels ensuite.
 *
 * Présentation par STORE : chaque magasin est une section repliée —
 * un clic sur son en-tête affiche ses lignes. Filtres : statut du dossier,
 * preuve, conformité + recherche libre (commande, téléphone, store,
 * commentaire, réclamation). Dès qu'un filtre est actif, les stores
 * correspondants se déplient automatiquement.
 */

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { getPavaState, subscribePava, updateLigne, type PavaLigne } from '@/lib/pava-store';
import type { LigneMeta } from '@/lib/pava/types';

const fmt = (n: number) => n.toLocaleString('fr-FR');

type Vue = 'toutes' | 'completes' | 'incompletes' | 'nonrenseignees';

function infos(ligne: PavaLigne) {
  const m: LigneMeta = ligne.meta ?? ({} as LigneMeta);
  const preuve = m.preuve || '';
  const conformite = m.conformite || '';
  const motif = m.motif_conformite || '';
  const renseignee = Boolean(preuve && conformite);
  const complete = renseignee && (conformite !== 'No' || motif.trim().length > 0);
  return { preuve, conformite, motif, reclamation: m.reclamation || '', renseignee, complete };
}

function LignePreuve({ ligne }: { ligne: PavaLigne }) {
  const m: LigneMeta = ligne.meta ?? ({} as LigneMeta);
  const [preuve, setPreuve] = useState(m.preuve || '');
  const [conformite, setConformite] = useState(m.conformite || '');
  const [motif, setMotif] = useState(m.motif_conformite || '');
  const [reclamation, setReclamation] = useState(m.reclamation || '');
  const [enCours, setEnCours] = useState(false);
  const [enregistre, setEnregistre] = useState(false);

  const touche = () => setEnregistre(false);
  const sauver = async () => {
    setEnCours(true);
    const ok = await updateLigne(ligne.id, {
      meta: {
        ...m,
        preuve,
        conformite,
        motif_conformite: conformite === 'No' ? motif.trim() : '',
        reclamation: reclamation.trim(),
      },
    });
    setEnCours(false);
    if (ok) setEnregistre(true);
  };

  const appariement = m.methode
    ? `${m.sdm_statut || 'SDM ?'} (${m.methode})`
    : 'non appariée';

  return (
    <tr>
      <td>
        <b>{ligne.cleCom || ligne.compte || '—'}</b>
        <div style={{ fontSize: 11, color: 'var(--g-muted)' }}>
          {m.date_compl || ligne.dateCompl || '—'} · tél. {m.telephone || '—'} · {ligne.montantOrigine != null ? `${fmt(ligne.montantOrigine)} MAD` : '—'}
        </div>
        <div style={{ fontSize: 11, color: 'var(--g-muted)' }}>SDM : {appariement}</div>
      </td>
      <td>
        <select className="g-chip" value={preuve} onChange={(e) => { setPreuve(e.target.value); touche(); }} aria-label="Preuve présente">
          <option value="">—</option>
          <option value="Dispo">Dispo</option>
          <option value="Indispo">Indispo</option>
        </select>
      </td>
      <td>
        <select className="g-chip" value={conformite} onChange={(e) => { setConformite(e.target.value); touche(); }} aria-label="Conformité">
          <option value="">—</option>
          <option value="Yes">Yes</option>
          <option value="No">No</option>
          <option value="N/A">N/A</option>
        </select>
      </td>
      <td>
        {conformite === 'No' ? (
          <input
            className="g-input"
            list="motifs-omar"
            placeholder="Motif (obligatoire si No)"
            value={motif}
            onChange={(e) => { setMotif(e.target.value); touche(); }}
            style={{ minWidth: 200, borderColor: motif.trim() ? undefined : 'var(--g-bad, #dc2626)' }}
          />
        ) : (
          <span style={{ color: 'var(--g-muted)' }}>—</span>
        )}
      </td>
      <td>
        <input
          className="g-input"
          placeholder="Id réclamation (si le store en a déposé)"
          value={reclamation}
          onChange={(e) => { setReclamation(e.target.value); touche(); }}
          style={{ minWidth: 150 }}
        />
      </td>
      <td>
        <button type="button" className={`g-btn g-btn--sm ${enregistre ? 'g-btn--ghost' : ''}`} disabled={enCours} onClick={() => { void sauver(); }}>
          {enCours ? '…' : enregistre ? '✓ Enregistré' : 'Enregistrer'}
        </button>
      </td>
    </tr>
  );
}

export default function PreuvesPage() {
  const snap = useSyncExternalStore(subscribePava, getPavaState, getPavaState);
  const [vue, setVue] = useState<Vue>('toutes');
  const [filtrePreuve, setFiltrePreuve] = useState('');
  const [filtreConf, setFiltreConf] = useState('');
  const [recherche, setRecherche] = useState('');
  const [deplies, setDeplies] = useState<Set<string>>(new Set());

  const stats = useMemo(() => {
    let renseignees = 0;
    let completes = 0;
    for (const l of snap.lignes) {
      const i = infos(l);
      if (i.renseignee) renseignees += 1;
      if (i.complete) completes += 1;
    }
    return { total: snap.lignes.length, renseignees, completes, restantes: snap.lignes.length - completes };
  }, [snap.lignes]);

  const filtresActifs = vue !== 'toutes' || filtrePreuve !== '' || filtreConf !== '' || recherche.trim() !== '';

  const groupes = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    const map = new Map<string, PavaLigne[]>();
    for (const l of snap.lignes) {
      const i = infos(l);
      if (vue === 'completes' && !i.complete) continue;
      if (vue === 'incompletes' && i.complete) continue;
      if (vue === 'nonrenseignees' && i.renseignee) continue;
      if (filtrePreuve === 'nonrenseignee' ? i.preuve : filtrePreuve ? i.preuve !== filtrePreuve : false) continue;
      if (filtreConf === 'nonrenseignee' ? i.conformite : filtreConf ? i.conformite !== filtreConf : false) continue;
      if (q) {
        const m: LigneMeta = l.meta ?? ({} as LigneMeta);
        const texte = `${l.cleCom || ''} ${l.compte} ${l.produit || ''} ${m.telephone || ''} ${m.motif_conformite || ''} ${m.reclamation || ''} ${m.sdm_statut || ''} ${m.methode || ''} ${m.raison || ''}`.toLowerCase();
        if (!texte.includes(q)) continue;
      }
      const store = l.produit || 'Store inconnu';
      const liste = map.get(store);
      if (liste) liste.push(l);
      else map.set(store, [l]);
    }
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'fr'))
      .map(([store, lignes]) => {
        let completes = 0;
        let montant = 0;
        for (const l of lignes) {
          if (infos(l).complete) completes += 1;
          montant += l.montantOrigine ?? 0;
        }
        return { store, lignes, completes, restantes: lignes.length - completes, montant };
      });
  }, [snap.lignes, vue, filtrePreuve, filtreConf, recherche]);

  const basculer = (store: string) => {
    setDeplies((prev) => {
      const next = new Set(prev);
      if (next.has(store)) next.delete(store);
      else next.add(store);
      return next;
    });
  };

  const boutonVue = (v: Vue, label: string, n: number) => (
    <button type="button" className={`g-btn g-btn--sm ${vue === v ? '' : 'g-btn--ghost'}`} onClick={() => setVue(v)}>{label} · {fmt(n)}</button>
  );

  return (
    <>
      <header className="g-top g-rise">
        <div>
          <div className="g-kicker"><i /> KFC · Americana — Preuves</div>
          <h1>Preuves (saisie Omar)</h1>
          <p className="g-lead">
            Commande « {snap.nomCommande} » · dossiers regroupés **par store** : cliquez sur un store pour afficher ses lignes
            et saisir les verdicts. « No » exige un commentaire. L’Analyse applique ensuite ces verdicts (règles R01–R06).
          </p>
        </div>
        <div className="g-tools">
          <Link className="g-btn g-btn--ghost" href="/admin/appariement">Appariement</Link>
          <Link className="g-btn" href="/admin/analyse">Aller à l’Analyse</Link>
        </div>
      </header>

      <datalist id="motifs-omar">
        <option value="Pas de commande sur la photo" />
        <option value="Commande à l’extérieur du store" />
        <option value="Une autre commande en photo" />
      </datalist>

      <section className="g-kpis">
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /></div><b className="g-value g-num">{fmt(stats.total)}</b><span className="g-label">Retours à documenter</span></article>
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /></div><b className="g-value g-num">{fmt(stats.renseignees)}</b><span className="g-label">Preuve + conformité renseignées</span></article>
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /></div><b className="g-value g-num" style={{ color: stats.completes === stats.total && stats.total > 0 ? 'var(--g-ok)' : undefined }}>{fmt(stats.completes)}</b><span className="g-label">Dossiers complets (motif si No)</span></article>
        <article className="g-kpi g-glass g-rise"><div className="g-kpi-top"><span className="g-kpi-ico" /></div><b className="g-value g-num" style={{ color: stats.restantes ? 'var(--g-bad)' : 'var(--g-ok)' }}>{fmt(stats.restantes)}</b><span className="g-label">Restants</span></article>
      </section>

      <section className="g-card g-glass g-rise">
        <div className="g-card-head">
          <div>
            <h3 className="g-card-title">Verdicts preuve / conformité — par store</h3>
            <p className="g-card-sub">
              Présente = photo du retour disponible dans Americana. Conforme = la photo prouve la remise de LA commande au store
              (commande visible, prise dans le store). Enregistrez chaque ligne avant de changer de filtre.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {boutonVue('toutes', 'Toutes', stats.total)}
            {boutonVue('completes', 'Complètes', stats.completes)}
            {boutonVue('incompletes', 'Incomplètes', stats.restantes)}
            {boutonVue('nonrenseignees', 'Non renseignées', stats.total - stats.renseignees)}
          </div>
        </div>

        <div className="g-pager" style={{ flexWrap: 'wrap', gap: 8 }}>
          <input
            className="g-input"
            style={{ maxWidth: 300 }}
            placeholder="Recherche libre : commande, téléphone, store, commentaire…"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
          />
          <select className="g-chip" value={filtrePreuve} onChange={(e) => setFiltrePreuve(e.target.value)} aria-label="Filtre preuve">
            <option value="">Preuve : toutes</option>
            <option value="Dispo">Dispo</option>
            <option value="Indispo">Indispo</option>
            <option value="nonrenseignee">Non renseignée</option>
          </select>
          <select className="g-chip" value={filtreConf} onChange={(e) => setFiltreConf(e.target.value)} aria-label="Filtre conformité">
            <option value="">Conformité : toutes</option>
            <option value="Yes">Yes</option>
            <option value="No">No</option>
            <option value="N/A">N/A</option>
            <option value="nonrenseignee">Non renseignée</option>
          </select>
          <span style={{ fontSize: 12.5, color: 'var(--g-muted)' }}>
            {fmt(groupes.reduce((s, g) => s + g.lignes.length, 0))} retour(s) · {fmt(groupes.length)} store(s){filtresActifs ? ' — filtres actifs : tout est déplié' : ''}
          </span>
        </div>
      </section>

      {snap.lignes.length === 0 ? (
        <p className="g-empty">Aucun retour dans cette commande. <Link href="/admin/importation">Importez l’extraction Glovo</Link> (retours uniquement), puis revenez ici.</p>
      ) : groupes.length === 0 ? (
        <p className="g-empty">Aucun retour ne correspond aux filtres actuels.</p>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {groupes.map(({ store, lignes, completes, restantes, montant }) => {
            const ouvert = filtresActifs || deplies.has(store);
            return (
              <section key={store} className="g-card g-glass g-rise">
                <div className="g-card-head">
                  <button
                    type="button"
                    className="g-btn g-btn--ghost g-btn--sm"
                    onClick={() => basculer(store)}
                    aria-expanded={ouvert}
                    title={ouvert ? 'Replier les lignes' : 'Afficher les lignes'}
                  >
                    {ouvert ? '▼' : '▶'}
                  </button>
                  <div style={{ flex: 1 }}>
                    <h3 className="g-card-title">{store}</h3>
                    <p className="g-card-sub">
                      {fmt(lignes.length)} retour(s) · {fmt(completes)} complet(s) · {fmt(restantes)} restant(s) · {fmt(montant)} MAD
                    </p>
                  </div>
                  <span className={`g-badge ${restantes === 0 ? 'is-ok' : completes === 0 ? 'is-muted' : 'is-warn'}`}><i className="g-dot" />{restantes === 0 ? 'Complet' : completes === 0 ? 'À faire' : 'En cours'}</span>
                </div>
                <div style={{ display: ouvert ? 'block' : 'none' }}>
                  <div className="g-table-wrap">
                    <table className="g-table">
                      <thead>
                        <tr>
                          <th>Retour Glovo</th><th>Preuve</th><th>Conformité</th><th>Motif si non conforme</th><th>Réclamation store</th><th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {lignes.map((l) => (
                          <LignePreuve key={`${snap.activeCommandeId}-${l.id}`} ligne={l} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
