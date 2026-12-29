# Versions — Flow Americana (un seul dossier projet)

Ce dossier est **le** projet Flow Americana. Il gère les deux problèmes :

1. **Problème 1 — Appariement** (page Appariement) : import des extractions
   brutes Glovo et SDM, croisement téléphone + dates (±N jours), cas douteux
   tranchés manuellement.
2. **Problème 2 — Preuves + remboursement** (pages Preuves → Analyse →
   Contrôle → Rapports) : saisie Omar des verdicts, puis contrôle des
   montants remboursables (3 masses, règles R01–R08).

## Retour arrière (si besoin)

La version « Problème 2 seul » (entrée = fichier assemblé d'Omar, sans les
pages Appariement/Preuves) est **archivée**, pas active :

- Archive : `../versions/flow-americana-probleme2-v1.zip`
- Note : `../docs/version-probleme2.md`

Pour y revenir : extraire cette archive **par-dessus ce même dossier**
(écrasement), puis `npm run dev`. Aucun second dossier projet à maintenir.

## Push GitHub (à donner avec chaque zip)

Quand un zip de modification est livré, joindre ces commandes (PowerShell,
dans le dossier du projet, après extraction du zip par-dessus) :

```powershell
cd C:\Users\User18\Desktop\flow-americana
git status
git add -A
git commit -m "<resume des modifications du zip>"
git push origin main
```

(Repo : https://github.com/Formajob/flow_americana.git — si push refusé :
`git pull origin main --rebase` puis `git push origin main`.)

## 2026-12-26 — Diagnostic « 0 retour Glovo » (fichier Drive « data decembre.xlsx »)

- Reproduction fidèle (SheetJS du projet + moteur actuel) sur le fichier Drive
  exact : feuilles « Data glovo brut » (8 156) et « Data SDM » (8 869)
  détectées, **559 retours** importés (2 retours du 30/11 hors mois 2026-12),
  appariement 368 certaine / 30 probable / 88 douteuse / 73 introuvable.
- Conclusion : le « 0 » venait d'un import fait avec la version précédente
  (avant la détection Glovo sans « order id ») ; les données locales de cet
  import ne contiennent pas les lignes Glovo → réimport nécessaire.
- Correctifs d'ergonomie (même livraison) : aperçu d'import par feuille avec
  le nombre réel de retours retenus (« 559 retour(s) RETURNED_TO_VENDOR
  importé(s) »), bouton d'import au nombre réel (plus 17 025 « lignes »),
  message guidé sur Appariement quand le SDM est chargé sans retours Glovo,
  repère « Moteur d'import v2 » en page Importation.
- Bouton de la page Appariement étendu (« Importer le fichier (Glovo + SDM) »
  + bouton dans le bloc vide) : importe les retours Glovo dans la commande
  active (dédoublonnage contre les lignes existantes uniquement) en plus du
  référentiel SDM ; testé sur le fichier Drive : 559 retours, réimport = 0.
