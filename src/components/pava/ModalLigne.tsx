'use client';

/** Fenêtre unique de correction d'une ligne (au lieu d'un formulaire répété sous chaque anomalie).
 *  Americana : store, motif du retour, montant MAD + attestations d'Omar
 *  (preuve consultée dans Americana, conformité, réclamation). */

import { useState } from 'react';
import type { PavaLigne } from '@/lib/pava-store';
import type { Anomaly } from '@/lib/pava/types';

interface Props {
  ligne: PavaLigne;
  anomalies: Anomaly[];
  onSave: (patch: Partial<PavaLigne>) => void;
  onDelete: () => void;
  onClose: () => void;
}

export default function ModalLigne({ ligne, anomalies, onSave, onDelete, onClose }: Props) {
  const m = ligne.meta;
  const [form, setForm] = useState({
    produit: ligne.produit, desc: ligne.desc,
    montantOrigine: String(ligne.montantOrigine ?? ''),
    preuve: m?.preuve || 'Dispo',
    conformite: m?.conformite || 'Yes',
    motif_conformite: m?.motif_conformite || '',
    sdm_statut: m?.sdm_statut || ligne.statut || '',
    reclamation: m?.reclamation || '',
    telephone: m?.telephone || '',
  });
  const set = (k: keyof typeof form, v: string) => setForm({ ...form, [k]: v });

  const enregistrer = () =>
    onSave({
      produit: form.produit, desc: form.desc,
      montantOrigine: form.montantOrigine === '' ? null : Number(form.montantOrigine),
      statut: form.sdm_statut,
      meta: m ? {
        ...m,
        raison: form.desc,
        preuve: form.preuve,
        conformite: form.conformite,
        motif_conformite: form.motif_conformite,
        sdm_statut: form.sdm_statut,
        reclamation: form.reclamation,
        telephone: form.telephone,
      } : m,
    });

  return (
    <div role="dialog" aria-modal="true" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(11,19,48,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="g-card g-glass" onClick={(e) => e.stopPropagation()} style={{ width: 'min(720px, 100%)', maxHeight: '90vh', overflow: 'auto', padding: 20 }}>
        <h3 className="g-card-title">Corriger la ligne · {ligne.feuille?.trim()} ligne {ligne.ligneExcel}</h3>
        <ul style={{ margin: '8px 0 12px', paddingLeft: 18, fontSize: 12 }}>
          {anomalies.map((a) => <li key={a.id}><b>{a.regle}</b> — {a.explication}</li>)}
        </ul>
        {m && (
          <p className="g-card-sub" style={{ marginBottom: 12 }}>
            {m.nom_client && <>Store : <b>{m.nom_client}</b> · </>}
            {m.cle_com && <>Commande Glovo : {m.cle_com} · </>}
            {m.no_serv && <>Commande SDM : {m.no_serv} · </>}
            {m.vendeur_nom && <>Livreur : {m.vendeur_nom} · </>}
            {m.methode && <>Appariement : {m.methode}</>}
          </p>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10 }}>
          <label>Store<input className="g-input" value={form.produit} onChange={(e) => set('produit', e.target.value)} /></label>
          <label>Motif du retour (Glovo)<input className="g-input" value={form.desc} onChange={(e) => set('desc', e.target.value)} /></label>
          <label>Montant de la commande (MAD)<input className="g-input" type="number" value={form.montantOrigine} onChange={(e) => set('montantOrigine', e.target.value)} /></label>
          <label>Preuve photo (dans Americana)
            <select className="g-input" value={form.preuve} onChange={(e) => set('preuve', e.target.value)}>
              <option>Dispo</option><option>Indispo</option>
            </select>
          </label>
          <label>Conformité de la preuve (attestation Omar)
            <select className="g-input" value={form.conformite} onChange={(e) => set('conformite', e.target.value)}>
              <option>Yes</option><option>No</option><option>N/A</option>
            </select>
          </label>
          <label>Motif de non-conformité<input className="g-input" value={form.motif_conformite} onChange={(e) => set('motif_conformite', e.target.value)} placeholder="Pas de commande sur la photo…" /></label>
          <label>Statut SDM
            <select className="g-input" value={form.sdm_statut} onChange={(e) => set('sdm_statut', e.target.value)}>
              <option>Canceled</option><option>Closed</option><option>Introuvable</option>
            </select>
          </label>
          <label>Réclamation du store (réf.)<input className="g-input" value={form.reclamation} onChange={(e) => set('reclamation', e.target.value)} placeholder="Ex : REF-7319" /></label>
          <label>Téléphone client<input className="g-input" value={form.telephone} onChange={(e) => set('telephone', e.target.value)} /></label>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <button type="button" className="g-btn g-btn--sm" onClick={enregistrer}>Enregistrer</button>
          <button type="button" className="g-btn g-btn--ghost g-btn--sm" onClick={() => { if (confirm('Retirer cette ligne du contrôle ?')) onDelete(); }}>Supprimer la ligne</button>
          <button type="button" className="g-btn g-btn--ghost g-btn--sm" onClick={onClose}>Annuler</button>
        </div>
      </div>
    </div>
  );
}
