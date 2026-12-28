import { redirect } from 'next/navigation';

/** Login annulé : /login redirige directement vers le tableau de bord. */
export default function LoginPage() {
  redirect('/admin');
}
