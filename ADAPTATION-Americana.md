# Flow Americana — adaptation du site Flow PAVA au métier KFC/Glovo

Adaptation locale du socle Flow PAVA vers Flow Americana · KFC (même code, mêmes composants, même charte Glassy),
adaptée **métier uniquement**. Le dépôt PAVA d'origine n'a pas été touché.
Aucune base de données modifiée : travail en mode **démo localStorage**
(aucune variable Supabase définie dans ce dossier).

## Même site, mêmes pages

Le menu suit le parcours PAVA : **Tableau de bord → Importation → Analyse →
Règles → Contrôle → Rapports** (+ Administration). Les pages Validation /
Réception / Factures de PAVA sont retirées : le parcours Americana fait le
triage en Contrôle puis produit les rapports. L'API interne est renommée
`/api/americana/*` et le paquet `flow-americana` — plus aucune mention PAVA
n'est affichée.

## Ce qui change (le principe et le calcul)

| Élément PAVA | Americana |
|---|---|
| Montant attendu = grille tarifaire (price plan) | Montant remboursable = montant de la commande **si preuve conforme (Yes)**, sinon **0 MAD** (preuve absente ou non conforme) |
| Règles R01–R15 (renouvellements, doublons, quantités…) | R01 preuve absente · R02 pas de commande sur la photo · R03 commande à l'extérieur du store · R04 introuvable dans SDM · R05 SDM « Closed » malgré le retour · R06 non-conforme sans réclamation · R07 téléphone anormal (correction auto : normaliser) · R08 collision de clé (info). **Page Règles** : chacune se coche/décoche (persistée dans les paramètres) ; le moteur n'exécute que les règles actives. Fenêtre d'appariement J±N réglable (défaut 4). |
| Import : factures VL/ACJ | Import : **fichier assemblé d'Omar** — l'onglet « DATA returned order » est détecté (noms de colonnes ou contenu), les verdicts (preuve, conformité, motif, statut SDM élargi, réclamation, méthode, téléphone) sont captés sur chaque ligne ; les autres onglets du classeur sont ignorés comme annexes |
| Collision de clé | Calculée au moteur : même téléphone normalisé + même jour sur plusieurs retours |
| Montants en $ | Montants en **MAD** partout (écrans, Excel, PDF, e-mail) |
| Factures (Excel/PDF/.eml) | Rapports : Synthèse, Remboursements (la règle Yes→montant / No→0), Détails, Anomalies, Référence (décembre réel : 415 conformes / 48 110,68 MAD — 143 non conformes / 17 115,74 — 3 N/A / 502,85 — total 561 / 65 729,27) |
| Démo sept./oct. 2026 | Démo « Retours décembre 2026 » : 60 retours simulés calibrés sur le fichier réel (motifs, verdicts, statuts SDM, réclamations) |

Le reste est inchangé : import en 2 temps (feuilles à confirmer, lots de 400,
clé anti-doublon), moteur déterministe (identifiants stables `R01|feuille|ligne`),
Contrôle par groupes (25/page, commentaire obligatoire pour ignorer,
corriger/valider/rouvrir, édition ligne par ligne avec les attestations d'Omar),
rôles Analyste/Admin/Directeur, versions numérotées des exports.

## Points de vigilance avant tout branchement base

- Les routes API `/api/pava/*` et les tables `pava_*` sont **celles de PAVA** :
  ne **pas** définir `NEXT_PUBLIC_SUPABASE_URL` sur cette copie tant que les
  tables `americana_*` (séparées, même base `Flow`) n'existent pas — le mode
  démo localStorage est le mode sûr par défaut.
- Le calcul « conforme = remboursable » est l'hypothèse par défaut du MVP ;
  la règle exacte pour le cas « conforme mais introuvable dans SDM » reste à
  confirmer (actuellement : R04 signale, le montant reste dû — décision à
  prendre en Contrôle).
- L'import du fichier réel suppose la même structure d'onglets/colonnes que
  décembre (détection par colonnes `order id`, `outlet name`, `Preuve`…).

## Vérification

`tsc --noEmit` OK · `next build` OK (routes : /, /admin, /admin/importation,
/admin/analyse, /admin/regles, /admin/controle, /admin/rapports, /admin/admin).
Sans login : `/` et `/login` ouvrent directement le tableau de bord.

## Versions

- **Problème 2 (gelée)** : `../versions/flow-americana-probleme2-v1.zip`
  (voir `../docs/version-probleme2.md`). Entrée = fichier assemblé d'Omar ;
  aucune page Appariement/Preuves.
- **Problème 1 + 2 (courante)** : import des extractions brutes Glovo (seuls les
  `RETURNED_TO_VENDOR` sont gardés) et SDM (référentiel sur la commande).
  Nouvelle page **Appariement** avant l'Analyse : candidate unique (téléphone
  identique, ±N jours) = auto (« Exacte »/« J±n ») ; candidates multiples le
  même jour ou téléphone à 1 chiffre près = douteux à trancher manuellement
  avec preuves ; aucune = introuvable (recherche manuelle possible).
  Nouvelle page **Preuves** : Omar saisit présence/conformité + motif si non
  conforme. Les champs écrits (`preuve`, `conformite`, `motif_conformite`,
  `sdm_statut`, `methode`, `reclamation`, `sdm_ref`) sont ceux que l'Analyse
  consommait déjà — moteur R01–R08 et 3 masses inchangés.
  Validation décembre (bruts rejoués) : 368 certaines + 31 probables auto,
  89 douteuses, 73 introuvables (total Omar : 73).
