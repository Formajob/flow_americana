import { redirect } from 'next/navigation';

/**
 * La racine ouvre directement le tableau de bord (pas de login).
 */
export default function HomePage() {
  redirect('/admin');
}
