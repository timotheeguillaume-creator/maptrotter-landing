// L'éditeur du site et l'interrupteur de la liste d'attente : un seul fichier, home/site.json.
//   { "liste": false, "editeur": null }   ou   { "liste": true, "editeur": { "nom": "…", "ville": "…", "etat": "…" } }
// Rien de ce qui est écrit ici n'invente un nom : tant que `editeur` est vide, les pages disent « une personne physique ».
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const siteFile = (root) => join(root, 'home', 'site.json');

export function readSite(root) {
  const s = JSON.parse(readFileSync(siteFile(root), 'utf8'));
  return { liste: s.liste === true, editeur: s.editeur ?? null };
}

export function writeSite(root, site) {
  writeFileSync(siteFile(root), JSON.stringify({ liste: site.liste === true, editeur: site.editeur ?? null }, null, 2) + '\n');
}

// Nom, ville et État sont tous les trois requis ; sinon l'éditeur est considéré comme vide.
export function editeurComplet(e) {
  return !!(e && typeof e === 'object' && ['nom', 'ville', 'etat'].every((k) => typeof e[k] === 'string' && e[k].trim()));
}

const ETAT_EN = { 'australie-occidentale': 'Western Australia' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Les textes que les repères <!--ed:clé-->…<!--/ed--> de la page des mentions reçoivent.
export function editeurTextes(e) {
  if (!editeurComplet(e)) {
    return {
      id: 'MapTrotter est édité par une personne physique.',
      by: 'par une personne physique',
      qui: 'MapTrotter est édité par une personne physique.',
      'qui-en': 'Maptrotter is published by an individual.',
    };
  }
  const nom = esc(e.nom.trim()), ville = esc(e.ville.trim()), etat = esc(e.etat.trim());
  const etatEn = esc((e.etat_en && String(e.etat_en).trim()) || ETAT_EN[e.etat.trim().toLowerCase()] || e.etat.trim());
  return {
    id: `MapTrotter est édité par ${nom}, à ${ville}, ${etat}.`,
    by: `par <strong>${nom}</strong>, à ${ville}, ${etat}`,
    qui: `${nom}, qui édite Maptrotter, à ${ville}, ${etat}.`,
    'qui-en': `${nom}, who publishes Maptrotter, in ${ville}, ${etatEn}.`,
  };
}

// Remplace le contenu de chaque repère ; refuse un repère inconnu.
export function poserEditeur(html, e) {
  const t = editeurTextes(e);
  return html.replace(/<!--ed:([a-z-]+)-->[\s\S]*?<!--\/ed-->/g, (m, k) => {
    if (!(k in t)) throw new Error('repère d’éditeur inconnu : ' + k);
    return `<!--ed:${k}-->${t[k]}<!--/ed-->`;
  });
}
