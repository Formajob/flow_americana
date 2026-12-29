'use client';

import { Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import Sidebar from './Sidebar';
import BarreChargement from '../pava/BarreChargement';
import CarteChargement from '../pava/CarteChargement';
import { AMERICANA_MENU, AMERICANA_SPACE_LABEL } from '@/lib/pava-menu';
import { getPavaState, subscribePava, EST_MODE_DB } from '@/lib/pava-store';
import { TITRE_ROLE } from '@/lib/pava-users';

/**
 * Coquille Flow Americana · KFC.
 * Le fond animé est déjà rendu par src/app/layout.tsx : ne pas en ajouter un second ici.
 *
 * Login annulé : aucun contrôle de session. L'app s'ouvre directement sur le
 * tableau de bord ; le rôle affiché vient du store (modifiable en Administration).
 *
 * Bandeau mode local : si Supabase n'est pas configuré (.env.local),
 * un avertissement s'affiche en haut de chaque page — les données restent
 * dans le navigateur au lieu d'aller dans une base externe.
 */
export default function RoleLayout({ children }: { children?: ReactNode }) {
  const [monte, setMonte] = useState(false);
  useEffect(() => setMonte(true), []);
  const snap = useSyncExternalStore(subscribePava, getPavaState, getPavaState);

  const nom = 'Americana';
  // Avant montage, le serveur ne connaît pas le rôle local : valeur par défaut
  // identique des deux côtés (évite les mismatches d'hydratation).
  const meta = `${TITRE_ROLE[monte ? snap.role : 'admin']} · KFC`;

  return (
    <div className="g-app">
      <Suspense fallback={<div className="g-side g-glass" />}>
        <Sidebar items={AMERICANA_MENU} spaceLabel={AMERICANA_SPACE_LABEL} userName={nom} userMeta={meta} />
      </Suspense>
      <main className="g-main">
        {monte && !EST_MODE_DB && (
          <div
            role="alert"
            style={{
              display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap',
              padding: '12px 16px', marginBottom: 14, borderRadius: 14,
              border: '1px solid rgba(220,38,38,.25)', background: 'rgba(220,38,38,.07)',
              color: '#991b1b', fontSize: 13, lineHeight: 1.5,
            }}
          >
            <b>⚠ Mode local — les données sont gérées localement, dans ce navigateur.</b>
          </div>
        )}
        <BarreChargement />
        {/* Les pages lisent le store (localStorage) : le serveur rend la démo.
            On n'affiche les enfants qu'après le montage client — serveur et
            navigateur rendent alors le même chargement, zéro mismatch. */}
        {monte ? children : (
          <CarteChargement titre="Chargement de Flow Americana…" texte="Vos commandes locales se chargent dans le navigateur." />
        )}
      </main>
    </div>
  );
}
