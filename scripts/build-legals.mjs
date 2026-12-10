// Met à jour legals.html : les polices et les styles de l'accueil (lus dans home/template.html) et l'éditeur (home/site.json).
// Usage : node scripts/build-legals.mjs      (aucune dépendance ; idempotent ; lancé aussi par scripts/liste.mjs)
// La page n'appelle personne : ni Google Fonts, ni CDN. Le texte de la page se modifie à la main, hors des repères.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readSite, poserEditeur } from './lib/editeur.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const template = readFileSync(join(ROOT, 'home', 'template.html'), 'utf8');
const zone = (name) => {
  const m = template.match(new RegExp(`/\\*\\[${name}\\]\\*/\\n([\\s\\S]*?)/\\*\\[/${name}\\]\\*/`));
  if (!m) throw new Error('zone absente du gabarit : ' + name);
  return m[1];
};
const fonts = template.match(/<script>\n\/\/ Montserrat[\s\S]*?<\/script>/)?.[0];
if (!fonts) throw new Error('script des polices introuvable dans le gabarit');

const CSS = `${zone('base')}${zone('top')}${zone('foot')}
.top{padding-bottom:6px}
.nav .lang{border:1px solid rgba(255,255,255,.14);color:var(--texte)}
.doc{flex:1;width:100%;max-width:760px;margin:0 auto;padding:26px 22px 40px}
.doc>*+*{margin-top:30px}
h1{font:900 clamp(28px,7.4vw,42px)/1.05 var(--titre);letter-spacing:.005em}
h2{margin-bottom:10px;font:800 19px/1.25 var(--titre)}
.doc p,.doc li{font:400 16px/1.6 var(--sys);color:var(--texte)}
.doc p+p,.doc ul+p,.doc p+ul{margin-top:12px}
.doc ul{padding-left:22px;color:var(--doux)}
.doc li+li{margin-top:8px}
.doc li strong{color:var(--texte)}
.doc .maj{margin-top:10px;color:var(--doux);font-size:14px}
.doc .pro{color:var(--doux);font-size:14px}
.doc a{color:var(--cyan);text-underline-offset:3px}
.doc code{padding:1px 5px;border-radius:5px;background:var(--eau);color:var(--parchemin);font:14px ui-monospace,Menlo,Consolas,monospace}
section[id]{scroll-margin-top:16px}
@media (min-width:900px){
  .top{padding:26px 48px 0}
  .brand img{width:250px}
  .doc{padding-top:44px}
  .foot{display:flex;justify-content:space-between;align-items:center;min-height:74px;padding:8px 48px 22px;text-align:left}
  .links{margin:0}
}
`;

const path = join(ROOT, 'legals.html');
let html = readFileSync(path, 'utf8');
const bloc = (name, body) => {
  const re = new RegExp(`(<!--${name}-->)[\\s\\S]*?(<!--/${name}-->)`);
  if (!re.test(html)) throw new Error('repère absent : ' + name);
  html = html.replace(re, (_, a, b) => `${a}\n${body.replace(/\n$/, '')}\n${b}`);
};
bloc('fonts', fonts);
bloc('css', `<style>
${CSS}</style>`);
// Les parties 18 (la liste d'attente) ne sont dans la page que liste allumée : home/legals-liste.html. Éteinte : aucune trace.
const site = readSite(ROOT);
bloc('q18', site.liste ? readFileSync(join(ROOT, 'home', 'legals-liste.html'), 'utf8').trimEnd().replace(/^/gm, '    ').trimStart() : '');
html = poserEditeur(html, site.editeur);
writeFileSync(path, html);
console.log('legals.html', html.length, 'octets');
