'use client';

/**
 * Règles Flow Americana · KFC — activer/désactiver chaque règle de détection (R01–R08)
 * et régler la fenêtre d'appariement Glovo ↔ SDM.
 * Une fois enregistrées, l'Analyse et le Contrôle se refont immédiatement
 * avec les règles actives (les règles décochées ne produisent plus d'anomalies).
 */

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import CarteChargement from '@/components/pava/CarteChargement';
import { getPavaState, subscribePava, setParams } from '@/lib/pava-store';
import { DEFAULT_PARAMS as DEFAUTS } from '@/lib/pava/types';
import { REGLES_META } from '@/lib/pava/rules';

export default function ReglesPage() {
  const snap = useSyncExternalStore(subscribePava, getPavaState, getPavaState);
  const [actives, setActives] = useState<Record<string, boolean>>(() => ({
    ...(DEFAUTS.regles_actives || {}),
    ...(snap.params.regles_actives || {}),
  }));
  const [fenetre, setFenetre] = useState(String(snap.params.fenetre_jours ?? DEFAUTS.fenetre_jours ?? 4));
  const [message, setMessage] = useState('');
  const [enCours, setEnCours] = useState(false);

  const basculer = (id: string, on: boolean) => setActives({ ...actives, [id]: on });
  const tout = (on: boolean) => {
    const m: Record<string, boolean> = {};
    for (const r of REGLES_META) m[r.id] = on;
    setActives(m);
  };
  const nbActives = REGLES_META.filter((r) => actives[r.id] !== false).length;

  const enregistrer = async () => {
    setEnCours(true);
    const ok = await setParams({
      ...snap.params,
      regles_actives: actives,
      fenetre_jours: Math.max(0, Math.floor(Number(fenetre) || 0)),
    });
    setEnCours(false);
    setMessage(ok === false
      ? 'Enregistrement impossible — réessayez.'
      : 'Règles enregistrées. L’Analyse et le Contrôle sont refaits immédiatement avec les règles actives.');
  };

  const badge = (c: string) =>
    c === 'REGLE' ? 'is-ok' : c === 'PROBABLE' ? 'is-info' : c === 'A_VALIDER' ? 'is-warn' : 'is-muted';

  return (
    <>
      <header className="g-top g-rise">
        <div>
          <div className="g-kicker"><i /> KFC · Americana</div>
          <h1>Règles</h1>
          <p className="g-lead">
            Activez ou désactivez les règles de détection des anomalies — les calculs de l&apos;Analyse et du Contrôle suivent immédiatement.
          </p>
        </div>
        <div className="g-tools">
          <span className="g-badge is-info"><i className="g-dot" />{nbActives}/{REGLES_META.length} règles actives</span>
          <Link className="g-btn" href="/admin/analyse">Voir l&apos;Analyse</Link>
        </div>
      </header>

      {snap.enChargement ? (
        <CarteChargement titre="Chargement des règles…" texte="Les paramètres du moteur sont récupérés depuis le store." />
      ) : (
        <>
          <section className="g-card g-glass g-rise">
            <div className="g-card-head">
              <div>
                <h3 className="g-card-title">Règles de détection (R01–R08)</h3>
                <p className="g-card-sub">
                  Décochez une règle pour qu&apos;elle ne produise plus d&apos;anomalies. Les décisions déjà prises en Contrôle sont conservées.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="g-btn g-btn--ghost g-btn--sm" onClick={() => tout(true)}>Tout activer</button>
                <button type="button" className="g-btn g-btn--ghost g-btn--sm" onClick={() => tout(false)}>Tout désactiver</button>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {REGLES_META.map((r) => {
                const on = actives[r.id] !== false;
                return (
                  <label
                    key={r.id}
                    style={{
                      display: 'flex', gap: 12, alignItems: 'flex-start', cursor: 'pointer',
                      padding: '10px 12px', borderRadius: 12, border: '1px solid var(--g-line, #e4e8f1)',
                      background: on ? 'rgba(37,99,235,.05)' : 'transparent', opacity: on ? 1 : 0.65,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) => basculer(r.id, e.target.checked)}
                      style={{ marginTop: 3 }}
                      aria-label={`Activer la règle ${r.id}`}
                    />
                    <span style={{ flex: 1 }}>
                      <span className="g-ref">{r.id}</span>{' '}
                      <b>{r.nom}</b>{' '}
                      <span className={`g-badge ${badge(r.confiance)}`}><i className="g-dot" />{r.confiance}</span>
                      <span style={{ display: 'block', fontSize: 12.5, color: 'var(--g-muted, #64748b)', marginTop: 3 }}>
                        {r.description}
                      </span>
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: on ? 'var(--g-ok, #15803d)' : 'var(--g-muted, #64748b)' }}>
                      {on ? 'Active' : 'Désactivée'}
                    </span>
                  </label>
                );
              })}
            </div>
          </section>

          <section className="g-card g-glass g-rise">
            <div className="g-card-head">
              <div>
                <h3 className="g-card-title">Paramètres d&apos;appariement</h3>
                <p className="g-card-sub">Utilisés par la règle R04 (commande introuvable dans SDM).</p>
              </div>
            </div>
            <label style={{ fontSize: 12, fontWeight: 700, display: 'inline-block' }}>
              Fenêtre de recherche Glovo ↔ SDM (jours, J±)
              <input
                className="g-input"
                type="number"
                min={0}
                max={30}
                value={fenetre}
                onChange={(e) => setFenetre(e.target.value)}
                style={{ marginTop: 6, maxWidth: 140 }}
              />
            </label>
            <p style={{ fontSize: 12, color: 'var(--g-muted, #64748b)', margin: '8px 0 0' }}>
              Par défaut 4 jours (J−4 → J+4) pour absorber le décalage horaire et les retards de saisie.
            </p>
          </section>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="g-btn" disabled={enCours} onClick={() => void enregistrer()}>
              {enCours ? 'Enregistrement…' : 'Enregistrer les règles'}
            </button>
            {message && <p style={{ margin: 0, fontSize: 13 }}><b>{message}</b></p>}
          </div>
        </>
      )}
    </>
  );
}
