import type { MenuItem } from '@/components/layout/Sidebar';

/**
 * Menu Flow Americana · KFC :
 * Tableau de bord → Importation → Analyse → Règles → Contrôle → Rapports.
 * Passé en prop au Sidebar portable (aucune dépendance lib/menu).
 */
export const AMERICANA_MENU: MenuItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', href: '/admin' },
  { id: 'importation', label: 'Importation', href: '/admin/importation' },
  { id: 'analyse', label: 'Analyse', href: '/admin/analyse' },
  { id: 'regles', label: 'Règles', href: '/admin/regles' },
  { id: 'controle', label: 'Contrôle', href: '/admin/controle' },
  { id: 'rapports', label: 'Rapports', href: '/admin/rapports' },
];

/** Alias historique (layout) — même menu. */
export const PAVA_MENU = AMERICANA_MENU;

export const PAVA_SPACE_LABEL = 'Espace Americana · KFC';
export const AMERICANA_SPACE_LABEL = 'Espace Americana · KFC';
