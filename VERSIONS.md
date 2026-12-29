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
