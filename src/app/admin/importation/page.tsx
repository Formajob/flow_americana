'use client';

/**
 * Importation Flow Americana · KFC — création de commande + import Excel/CSV.
 * Chaque commande = une entrée/projet avec historique.
 * « Data importés » affiche un sommaire des lignes importées (pas toutes les lignes).
 */

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { getPavaState, subscribePava, addImportedFile, createCommande, setActiveCommande, setExtractionSdm, addHistorique, addVersion, type PavaLigne } from '@/lib/pava-store';
import { detecterFeuille, normaliserLigne, ligneDepuisRow, type FeuilleDetectee } from '@/lib/pava/normalize';
import { montantAttendu } from '@/lib/pava/price-plan';
import { lignesSdmDepuisExcel } from '@/lib/pava/appariement';

function fmt(n: number) {
  return Number(n || 0).toLocaleString('fr-FR');
}

interface FeuillePrete {
  nom: string;
  detectee: FeuilleDetectee;
  rows: Record<string, unknown>[];
  coche: boolean;
  /** N° de ligne Excel (1-based) de la première ligne de données. */
  ligneDepart: number;
}

export default function ImportationPage() {
  const snap = useSyncExternalStore(subscribePava, getPavaState, getPavaState);
  const [message, setMessage] = useState('');
  const [chargement, setChargement] = useState(false);
  const [pending, setPending] = useState<{ nomFichier: string; nomCommande: string; mois: string; feuilles: FeuillePrete[] } | null>(null);
  const [filtreMois, setFiltreMois] = useState(true);



  /** Étape 1 — analyser le fichier : feuilles détectées, à confirmer. */
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setChargement(true);
    setMessage('');
    setPending(null);
    try {
      const XLSX = await import('xlsx');
      const buf = await f.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      // Classeur assemblé d'Omar ? (onglet retours + preuve/conformité) :
      // ses annexes brutes restent alors ignorées (pas de double import).
      const aAssemble = wb.SheetNames.some((nm) => {
        if (!/returned order/i.test(nm)) return false;
        const tetes = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nm], { header: 1, defval: '', range: { s: { r: 0, c: 0 }, e: { r: 16, c: 40 } } });
        const cols = new Set(tetes.flat().map((c) => String(c ?? '').toLowerCase().trim()));
        return cols.has('preuve') && cols.has('conformite');
      });
      const feuilles: FeuillePrete[] = [];
      for (const nomFeuille of wb.SheetNames) {
        const ws = wb.Sheets[nomFeuille];
        // Les exports bruts ont souvent des lignes de titre AVANT les en-têtes
        // (« COMMANDE DETAIL… », « Données du: … », « Mise à jour : … ») :
        // on cherche la vraie ligne d'en-têtes au lieu de supposer la ligne 1,
        // sinon les colonnes sont fausses et la feuille est ignorée.
        const brut = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
        if (brut.length === 0) continue;
        const MARQUEURS = ['no cli', 'no client', 'num_cli', 'no_serv', 'cle_com', 'date saisie', 'date complétée', 'type commande', 'groupe service', 'cd_src_com', 'no source ci', 'paiement_pav', 'quantite services', 'desc_abr_serv', 'sous_famille_aff', 'order id', 'outlet name', 'preuve', 'conformite', 'statut sdm', 'id reclamation', 'phone number', 'order amount', 'reason'];
        let idxEntete = 0;
        for (let i = 0; i < Math.min(brut.length, 15); i++) {
          const cellules = brut[i].map((c) => String(c ?? '').toLowerCase().trim());
          if (MARQUEURS.filter((m) => cellules.includes(m)).length >= 2) { idxEntete = i; break; }
        }
        const entetes = brut[idxEntete].map((c, j) => String(c ?? '').trim() || `col_${j}`);
        const rows: Record<string, unknown>[] = [];
        for (let i = idxEntete + 1; i < brut.length; i++) {
          const r = brut[i];
          if (!r.some((c) => String(c ?? '').trim() !== '')) continue;
          rows.push(Object.fromEntries(entetes.map((h, j) => [h, r[j] ?? ''])));
        }
        if (rows.length === 0) continue;
        const colonnes = entetes;
        // Échantillon de lignes : la détection par contenu (feuille renommée)
        // s'appuie sur les colonnes ET les valeurs.
        const detectee = detecterFeuille(nomFeuille, colonnes, rows.slice(0, 50), f.name, aAssemble);
        // Feuilles de référence (Price Plan, synthèse, COM, inconnues) : jamais
        // des lignes facturables → décochées et verrouillées à l'import.
        const coche = !detectee.ignorer;
        feuilles.push({ nom: nomFeuille, detectee, rows, coche, ligneDepart: idxEntete + 2 });
      }
      setFiltreMois(true);
      if (feuilles.length === 0) {
        setMessage('Aucune feuille exploitable trouvée dans ce fichier.');
      } else {
        const nomCommande = f.name.replace(/\.[^.]+$/, '').trim() || 'Retours';
        const comptesMois = new Map<string, number>();
        for (const feuille of feuilles) {
          if (feuille.detectee.ignorer || !feuille.coche) continue;
          for (const row of feuille.rows) {
            const norm = normaliserLigne(row, feuille.detectee, 0, '');
            if (norm.mois_compl) comptesMois.set(norm.mois_compl, (comptesMois.get(norm.mois_compl) || 0) + 1);
          }
        }
        const moisDetecte = [...comptesMois.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
          || snap.mois
          || new Date().toISOString().slice(0, 7);
        setPending({ nomFichier: f.name, nomCommande, mois: moisDetecte, feuilles });
      }
    } catch {
        setMessage('Format de fichier non reconnu (.xlsx, .xls, .csv).');
    } finally {
      setChargement(false);
      e.target.value = '';
    }
  };

  // Répartition des lignes par mois de complétion (filtre mensuel à l'import :
  // un export brut annuel importé dans une commande « novembre » ne doit pas
  // tout timbrer novembre).
  const comptesMois = useMemo(() => {
    if (!pending || !pending.mois) return null;
    let dedans = 0, dehors = 0, inconnu = 0;
    for (const f of pending.feuilles) {
      if (f.detectee.ignorer || !f.coche) continue;
      for (const row of f.rows) {
        const n = normaliserLigne(row, f.detectee, 0, pending.mois);
        if (!n.mois_compl) inconnu++;
        else if (n.mois_compl === pending.mois) dedans++;
        else dehors++;
      }
    }
    return { dedans, dehors, inconnu };
  }, [pending]);

  /** RF-01 — lignes présentes dans le fichier mais NON facturables
   *  (annulées, encore en saisie, diminutions). Elles sont écartées à
   *  l'import : les anciennes factures ne les contiennent jamais. */
  const nonFacturables = useMemo(() => {
    if (!pending) return { total: 0, parStatut: {} as Record<string, number> };
    const parStatut: Record<string, number> = {};
    let total = 0;
    const exclus = snap.params.statuts_exclus ?? ['ANNULEE', 'SAISIE', 'DIMINUTION'];
    for (const f of pending.feuilles) {
      if (f.detectee.ignorer || !f.coche) continue;
      for (const row of f.rows) {
        const n = normaliserLigne(row, f.detectee, 0, pending.mois);
        if (n.ligne_total || !n.statut) continue;
        if (!exclus.includes(n.statut)) continue;
        // (le filtre mensuel s'applique après : on compte ici toutes les lignes du fichier)
        parStatut[n.statut] = (parStatut[n.statut] || 0) + 1;
        total++;
      }
    }
    return { total, parStatut };
  }, [pending, snap.params.statuts_exclus]);

  /** Nombre de lignes réellement importées (mêmes filtres que `importer`) :
   *  extraction Glovo = retours RETURNED_TO_VENDOR uniquement, SDM = référentiel
   *  (0 ligne). Évite d'annoncer des milliers de « lignes » pour 559 retours. */
  const importPrevu = useMemo(() => {
    const parFeuille: Record<string, number> = {};
    let total = 0;
    if (!pending) return { parFeuille, total };
    const exclus = snap.params.statuts_exclus ?? ['ANNULEE', 'SAISIE', 'DIMINUTION'];
    for (const f of pending.feuilles) {
      if (f.detectee.ignorer || !f.coche) continue;
      if (f.detectee.extraction === 'sdm') { parFeuille[f.nom] = 0; continue; }
      let nFeuille = 0;
      for (const row of f.rows) {
        const n = normaliserLigne(row, f.detectee, 0, pending.mois);
        if (n.ligne_total) continue;
        if (n.statut && exclus.includes(n.statut)) continue;
        if (f.detectee.extraction === 'glovo' && n.statut !== 'RETURNED_TO_VENDOR') continue;
        if (filtreMois && pending.mois && n.mois_compl && n.mois_compl !== pending.mois) continue;
        nFeuille++;
      }
      parFeuille[f.nom] = nFeuille;
      total += nFeuille;
    }
    return { parFeuille, total };
  }, [pending, filtreMois, snap.params.statuts_exclus]);
  const nbImport = importPrevu.total;

  /** Étape 2 — importer les feuilles cochées après confirmation.
   * Les feuilles de référence (Price Plan, synthèse ou COM) sont ignorées :
   * elles ne sont jamais des lignes facturables (sinon double comptage). */
  const importer = async () => {
    if (!pending) return;
    if (!pending.nomCommande.trim()) {
      setMessage('Veuillez saisir le nom de la commande.');
      return;
    }
    if (!pending.mois.trim()) {
      setMessage('Veuillez renseigner la période concernée.');
      return;
    }

    let lignesPotentielles = 0;
    let lignesHorsPeriode = 0;
    let lignesTotales = 0;
    for (const feuille of pending.feuilles) {
      if (feuille.detectee.ignorer || !feuille.coche) continue;
      if (feuille.detectee.extraction === 'sdm') continue; // référentiel d'appariement, pas des lignes
      for (let i = 0; i < feuille.rows.length; i++) {
        const norm = normaliserLigne(feuille.rows[i], feuille.detectee, feuille.ligneDepart + i, pending.mois);
        if (norm.ligne_total) { lignesTotales++; continue; }
        if (feuille.detectee.extraction === 'glovo' && norm.statut !== 'RETURNED_TO_VENDOR') continue;
        if (filtreMois && pending.mois && norm.mois_compl && norm.mois_compl !== pending.mois) { lignesHorsPeriode++; continue; }
        lignesPotentielles++;
      }
    }
    if (lignesPotentielles === 0) {
      setMessage(
        lignesHorsPeriode > 0
          ? `Aucune ligne exploitable : ${lignesHorsPeriode.toLocaleString('fr-FR')} ligne(s) sont hors de la période ${pending.mois}. Décochez le filtre de période pour les importer.`
          : lignesTotales > 0
            ? `${lignesTotales.toLocaleString('fr-FR')} ligne(s) ont été interprétées comme totals. Vérifiez la feuille « DATA returned order ».`
            : 'Aucune ligne exploitable : aucune feuille retenue ne contient de ligne de données.'
      );
      return;
    }

    setMessage('Création de la commande…');
    const ancienActif = snap.activeCommandeId;
    const cree = await createCommande(pending.nomCommande.trim(), pending.mois);
    if (!cree) {
      setMessage(snap.erreur || 'Création impossible. Vérifiez la période et le nom de la commande.');
      return;
    }

    const nouvelles: PavaLigne[] = [];
    const feuilles: string[] = [];
    const ignorees: string[] = [];
    let horsMois = 0;
    let ecartesStatut = 0;
    let ecartesHorsRetour = 0;
    const sdmBrutes: Record<string, unknown>[] = [];
    const parStatutEcart: Record<string, number> = {};
    let compteur = 1;

    for (const f of pending.feuilles) {
      if (f.detectee.ignorer) {
        ignorees.push(f.nom);
        continue;
      }
      if (!f.coche) continue;
      feuilles.push(`${f.nom} (${f.detectee.format}/${f.detectee.nature})`);
      if (f.detectee.extraction === 'sdm') { sdmBrutes.push(...f.rows); continue; }
      for (let i = 0; i < f.rows.length; i++) {
        const norm = normaliserLigne(f.rows[i], f.detectee, f.ligneDepart + i, pending.mois);
        if (norm.ligne_total) continue;
        // RF-01 : seules les commandes COMPLÉTÉ sont facturées. Les lignes
        // annulées / en saisie / en diminution sont écartées (jamais importées
        // dans la facture) et comptées dans le compte rendu d'import.
        const exclus = snap.params.statuts_exclus ?? ['ANNULEE', 'SAISIE', 'DIMINUTION'];
        if (norm.statut && exclus.includes(norm.statut)) {
          ecartesStatut++;
          parStatutEcart[norm.statut] = (parStatutEcart[norm.statut] || 0) + 1;
          continue;
        }
        // Extraction Glovo brute : seuls les retours au store relèvent du contrôle.
        if (f.detectee.extraction === 'glovo' && norm.statut !== 'RETURNED_TO_VENDOR') { ecartesHorsRetour++; continue; }
        // Filtre mensuel : un export annuel importé dans une commande mensuelle
        // ne garde que les lignes complétées ce mois-là (sans date : conservées).
        if (filtreMois && pending.mois && norm.mois_compl && norm.mois_compl !== pending.mois) { horsMois++; continue; }
        const id = `${pending.mois}-IMP-${String(compteur++).padStart(4, '0')}`;
        norm.ligne_id = id;
        // Déménagement : si la raison officielle est vide mais que la ligne
        // source mentionne un déménagement → alimente R09 (la ligne brute
        // n'est plus envoyée au serveur, on capture l'info ici).
        if (!norm.raison && Object.values(f.rows[i]).some((v) => /DEMENAG/i.test(String(v)))) {
          norm.raison = 'DEMENAGEMENT';
        }
        // montantCalcule = prix attendu du price plan (sinon le montant facturé) → totaux du tableau de bord.
        // PAS de `brut` dans l'envoi : 3 579 lignes + brut ≈ 5,3 Mo > limite 4,5 Mo
        // de Vercel (erreur 413). Sans brut ≈ 2 Mo, et le brut n'est jamais relu.
        const calcule = montantAttendu(norm) ?? norm.paiement_pav ?? undefined;
        nouvelles.push(ligneDepuisRow(norm, id, calcule));
      }
    }
    if (nouvelles.length === 0) {
      if (sdmBrutes.length > 0) {
        // Fichier SDM seul : rattacher le référentiel à la commande Glovo existante.
        const rowsSdm = lignesSdmDepuisExcel(sdmBrutes);
        if (ancienActif) await setActiveCommande(ancienActif);
        await setExtractionSdm(rowsSdm);
        setChargement(false);
        setPending(null);
        setMessage(`Extraction SDM enregistrée : ${rowsSdm.length.toLocaleString('fr-FR')} commandes prêtes pour l'appariement. Importez maintenant l'extraction Glovo (retours), puis ouvrez la page Appariement.`);
        return;
      }
      setMessage('Aucune ligne exploitable dans les feuilles cochées.');
      return;
    }
    setChargement(true);
    // Gros volume : l'envoi est découpé en lots de 400 lignes pour rester
    // sous la limite de 4,5 Mo de Vercel (erreur 413). La progression est
    // affichée lot par lot depuis le store.
    const nbLots = Math.ceil(nouvelles.length / 400);
    setMessage(
      nouvelles.length > 900
        ? `Enregistrement de ${nouvelles.length.toLocaleString('fr-FR')} lignes en ${nbLots} lots de 400 (limite Vercel)…`
        : `Enregistrement de ${nouvelles.length} lignes dans la base…`
    );
    const ok = await addImportedFile(
      { id: `f-${Date.now()}`, nom: pending.nomFichier, date: new Date().toLocaleString('fr-FR'), feuilles, nbLignes: nouvelles.length, mois: pending.mois },
      nouvelles
    );
    setChargement(false);
    setPending(null);
    let nbSdm = 0;
    if (ok && sdmBrutes.length > 0) {
      const rowsSdm = lignesSdmDepuisExcel(sdmBrutes);
      nbSdm = rowsSdm.length;
      await setExtractionSdm(rowsSdm);
    }
    if (ok) {
      const detailStatuts = Object.entries(parStatutEcart)
        .map(([s2, n2]) => `${n2.toLocaleString('fr-FR')} ${s2.toLowerCase()}`)
        .join(', ');
      setMessage(
        `${nouvelles.length} lignes importées et enregistrées.` +
        (ecartesStatut ? ` Écartées (statuts non retenus : ${detailStatuts}).` : '') +
        (horsMois ? ` ${horsMois.toLocaleString('fr-FR')} ligne(s) hors mois ${pending.mois} ignorée(s).` : '') +
        (ignorees.length ? ` Feuilles ignorées : ${ignorees.join(', ')}.` : '') +
        (ecartesHorsRetour ? ` ${ecartesHorsRetour.toLocaleString('fr-FR')} commande(s) Glovo non retournée(s) écartée(s).` : '') +
        (nbSdm ? ` Extraction SDM : ${nbSdm.toLocaleString('fr-FR')} commandes enregistrées pour l'appariement.` : '') +
        (pending.feuilles.some((f) => f.detectee.extraction === 'glovo') ? ' Passez à l’Appariement.' : ' Passez à l’Analyse.')
      );
    } else {
      setMessage(snap.erreur || 'Enregistrement impossible — réessayez.');
    }
  };

  const telechargerCommande = async () => {
    if (snap.lignes.length === 0) {
      setMessage('Aucune ligne à télécharger pour l’instant : choisissez un fichier Excel ou CSV ci-dessous, confirmez l’import, puis revenez cliquer ici.');
      return;
    }
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const rows = snap.lignes.map((l) => ({
      Feuille: l.feuille, 'Ligne Excel': l.ligneExcel, 'Commande Glovo': l.compte,
      Store: l.produit, 'Motif retour': l.desc,
      Preuve: l.meta?.preuve || '', 'Conformité': l.meta?.conformite || '',
      'Motif conformité': l.meta?.motif_conformite || '', 'Statut SDM': l.meta?.sdm_statut || l.statut || '',
      'Réclamation': l.meta?.reclamation || '', 'Méthode': l.meta?.methode || '', 'Téléphone': l.meta?.telephone || '',
      'Montant déclaré (MAD)': l.montantOrigine, 'Remboursement attendu (MAD)': l.montantCalcule,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Data importés');
    const nomFichier = (snap.nomCommande || 'commande').replace(/[\\/:*?"<>|]/g, '_');
    XLSX.writeFile(wb, `${nomFichier}.xlsx`);
    // Version tracée dans la base (une version par étape, nommée d'après la commande)
    void addVersion('importation', `${nomFichier}.xlsx`, snap.lignes.length);
  };

  // Sommaire des lignes importées : par type de produit + total général
  const sommaire = (() => {
    const parProduit = new Map<string, { lignes: number; qte: number; montant: number }>();
    for (const l of snap.lignes) {
      const cle = l.produit || l.famille || '—';
      const e = parProduit.get(cle) || { lignes: 0, qte: 0, montant: 0 };
      e.lignes += 1;
      e.qte += l.quantite || 0;
      e.montant += l.montantOrigine ?? 0;
      parProduit.set(cle, e);
    }
    return [...parProduit.entries()].sort((a, b) => b[1].lignes - a[1].lignes);
  })();
  const totalLignes = snap.lignes.length;
  const totalQte = snap.lignes.reduce((s, l) => s + (l.quantite || 0), 0);
  const totalMontant = snap.lignes.reduce((s, l) => s + (l.montantOrigine ?? 0), 0);

  return (
    <>
      <header className="g-top g-rise">
        <div>
          <div className="g-kicker"><i /> KFC · Americana</div>
          <h1>Importation</h1>
          <p className="g-lead">Importez ici l’extraction Glovo et/ou l’extraction SDM (feuilles détectées automatiquement, dans n’importe quel ordre) — tout se traite ensuite en Appariement, sans réimport.</p>
          <p style={{ fontSize: 12, color: 'var(--g-muted, #6b7280)', marginTop: 4 }}>Moteur d’import v2 — les extractions Glovo/SDM sont reconnues même sans identifiants de commande (« order id »).</p>
        </div>
        <div className="g-tools">
          <Link className="g-btn" href="/admin/analyse">Passer à l&apos;Analyse</Link>
        </div>
      </header>

      {snap.enChargement && (
        <p className="g-lead" style={{ marginTop: -6 }}>Chargement des commandes depuis la base…</p>
      )}
      {snap.erreur && (
        <div className="g-card g-glass" style={{ borderColor: 'var(--g-bad, #dc2626)' }}>
          <p style={{ fontSize: 13 }}><b>Erreur base de données :</b> {snap.erreur}</p>
        </div>
      )}

      <section className="g-card g-glass g-rise">
        <div className="g-card-head">
          <div>
            <h3 className="g-card-title">Importer le fichier</h3>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label className="g-btn" style={{ display: 'inline-flex', cursor: chargement ? 'wait' : 'pointer' }}>
            {chargement ? 'Lecture en cours…' : 'Choisir un fichier Excel ou CSV'}
            <input type="file" accept=".xlsx,.xls,.csv" onChange={onFile} style={{ display: 'none' }} disabled={chargement} />
          </label>
          <button type="button" className="g-btn g-btn--ghost" onClick={telechargerCommande}>
            Télécharger la commande (.xlsx){totalLignes > 0 ? ` — ${totalLignes.toLocaleString('fr-FR')} lignes` : ''}
          </button>
        </div>

        {pending && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--g-line, #e4e8f1)' }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <label style={{ flex: '1 1 260px', fontSize: 12, fontWeight: 700 }}>
                Nom de la commande *
                <input
                  className="g-input"
                  value={pending.nomCommande}
                  required
                  onChange={(e) => setPending({ ...pending, nomCommande: e.target.value })}
                  style={{ marginTop: 6 }}
                />
              </label>
              <label style={{ fontSize: 12, fontWeight: 700 }}>
                Période *
                <input
                  className="g-input"
                  type="month"
                  value={pending.mois}
                  required
                  onChange={(e) => setPending({ ...pending, mois: e.target.value })}
                  style={{ marginTop: 6, maxWidth: 170 }}
                />
              </label>
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              {pending.feuilles.map((f, i) => (
                <label key={f.nom} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, padding: '8px 10px', borderRadius: 10, background: f.coche ? 'rgba(37,99,235,.05)' : 'transparent', border: '1px solid var(--g-line, #e4e8f1)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={f.coche}
                    disabled={Boolean(f.detectee.ignorer)}
                    onChange={(e) => {
                      const feuilles = pending.feuilles.map((x, j) => (j === i ? { ...x, coche: e.target.checked } : x));
                      setPending({ ...pending, feuilles });
                    }}
                  />
                  <span style={{ flex: 1 }}>
                    <b>{f.nom}</b> · {f.detectee.ignorer ? 'référence (non importée)' : f.detectee.nature} · {f.rows.length.toLocaleString('fr-FR')} ligne(s)
                    {f.detectee.extraction === 'glovo' && !f.detectee.ignorer && (
                      <span style={{ color: (importPrevu.parFeuille[f.nom] ?? 0) > 0 ? 'var(--g-ok, #15803d)' : 'var(--g-bad, #dc2626)', fontWeight: 700 }}>
                        {' '}· {(importPrevu.parFeuille[f.nom] ?? 0).toLocaleString('fr-FR')} retour(s) RETURNED_TO_VENDOR importé(s)
                      </span>
                    )}
                    {f.detectee.extraction === 'sdm' && !f.detectee.ignorer && (
                      <span style={{ color: 'var(--g-ok, #15803d)' }}>{' '}· référentiel d’appariement (pas une ligne)</span>
                    )}
                    {f.detectee.avertissement && (
                      <span style={{ color: 'var(--g-warn, #b45309)' }}> — {f.detectee.avertissement}</span>
                    )}
                  </span>
                </label>
              ))}
            </div>
            {nonFacturables.total > 0 && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, padding: '8px 10px', borderRadius: 10, background: 'rgba(220,38,38,.06)', border: '1px solid rgba(220,38,38,.25)', marginTop: 8 }}>
                <span style={{ flex: 1 }}>
                  <b>{nonFacturables.total.toLocaleString('fr-FR')} ligne(s) écartée(s) automatiquement</b> — elles ne sont pas retenues pour le contrôle
                  ({Object.entries(nonFacturables.parStatut).map(([st, n]) => `${n.toLocaleString('fr-FR')} ${st.toLowerCase()}`).join(', ')}).
                  Seuls les retours <b>RETURNED_TO_VENDOR</b> du fichier assemblé sont contrôlés.
                </span>
              </div>
            )}
            {pending.mois && comptesMois && comptesMois.dehors > 0 && (
              <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, padding: '8px 10px', borderRadius: 10, background: 'rgba(217,119,6,.06)', border: '1px solid var(--g-line, #e4e8f1)', cursor: 'pointer', marginTop: 8 }}>
                <input type="checkbox" checked={filtreMois} onChange={(e) => setFiltreMois(e.target.checked)} />
                <span style={{ flex: 1 }}>
                  Ne garder que les retours de <b>{pending.mois}</b> — {comptesMois.dehors.toLocaleString('fr-FR')} ligne(s) d&apos;autres mois seront ignorées
                  {comptesMois.inconnu > 0 && <> ({comptesMois.inconnu.toLocaleString('fr-FR')} sans date : conservées)</>}
                </span>
              </label>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="g-btn" disabled={chargement} onClick={() => void importer()}>
                {chargement
                  ? snap.progression
                    ? `Envoi… ${snap.progression.fait}/${snap.progression.total} lots`
                    : 'Enregistrement…'
                  : `Créer la commande et importer (${nbImport.toLocaleString('fr-FR')} lignes)`}
              </button>
              <button type="button" className="g-btn g-btn--ghost" disabled={chargement} onClick={() => setPending(null)}>Annuler</button>
            </div>
            {chargement && snap.progression && snap.progression.total > 1 && (
              <div style={{ marginTop: 10 }}>
                <div style={{ height: 6, borderRadius: 99, background: 'var(--g-line, #e4e8f1)', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.round((snap.progression.fait / snap.progression.total) * 100)}%`,
                      background: 'var(--g-accent, #2563eb)',
                      transition: 'width .2s ease',
                    }}
                  />
                </div>
                <p style={{ fontSize: 12, color: 'var(--g-muted, #6b7280)', margin: '6px 0 0' }}>
                  Lot {snap.progression.fait} sur {snap.progression.total}
                </p>
              </div>
            )}
          </div>
        )}
        {message && <p style={{ marginTop: 12, fontSize: 13 }}><b>{message}</b></p>}
      </section>

      <section className="g-card g-glass g-rise">
        <div className="g-card-head">
          <div>
            <h3 className="g-card-title">Données importées</h3>
          </div>
          <span className="g-badge is-info"><i className="g-dot" />{totalLignes} lignes</span>
        </div>
        {snap.fichiers.length > 0 && (
          <div className="g-table-wrap" style={{ marginBottom: 16 }}>
            <table className="g-table">
              <thead><tr><th>Fichier</th><th>Date</th><th>Feuilles</th><th style={{ textAlign: 'right' }}>Lignes</th></tr></thead>
              <tbody>
                {snap.fichiers.map((f) => (
                  <tr key={f.id}>
                    <td><b>{f.nom}</b></td>
                    <td>{f.date}</td>
                    <td style={{ maxWidth: 320 }}>{f.feuilles.join(' · ')}</td>
                    <td style={{ textAlign: 'right' }}>{f.nbLignes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalLignes === 0 ? (
          <p className="g-empty">Aucune ligne pour cette commande. Importez un fichier pour commencer.</p>
        ) : (
          <div className="g-table-wrap">
            <table className="g-table">
              <thead><tr><th>Store</th><th style={{ textAlign: 'right' }}>Retours</th><th style={{ textAlign: 'right' }}>Montant déclaré</th></tr></thead>
              <tbody>
                {sommaire.map(([p, v]) => (
                  <tr key={p}>
                    <td><b>{p}</b></td>
                    <td style={{ textAlign: 'right' }}>{v.lignes}</td>
                    <td style={{ textAlign: 'right' }}>{fmt(v.montant)} MAD</td>
                  </tr>
                ))}
                <tr>
                  <td><b>Total</b></td>
                  <td style={{ textAlign: 'right' }}><b>{totalLignes}</b></td>
                  <td style={{ textAlign: 'right' }}><b>{fmt(totalMontant)} MAD</b></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <div className="g-card-foot">
          <span>{snap.fichiers.length} fichiers importés</span>
          <span>Historique</span>
        </div>
      </section>
    </>
  );
}
