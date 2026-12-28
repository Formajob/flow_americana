import { NextResponse, type NextRequest } from 'next/server';

/**
 * Login annulé : ce proxy ne bloque PLUS rien (aucune redirection).
 * Il existe uniquement pour écraser l'ancien garde d'accès des versions
 * précédentes quand le zip est extrait par-dessus un dossier existant :
 * sans ce fichier, l'ancien proxy.ts continuerait de renvoyer /admin
 * vers /login alors que /login renvoie vers /admin → boucle infinie
 * (ERR_TOO_MANY_REDIRECTS).
 */
export function proxy(_req: NextRequest) {
  return NextResponse.next();
}

export const config = {
  matcher: ['/api/americana/:path*', '/admin/:path*'],
};
