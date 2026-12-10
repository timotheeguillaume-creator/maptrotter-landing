// L'interrupteur de la liste d'attente : un seul fichier (home/site.json), une seule commande.
//
//   node scripts/liste.mjs etat    dit si la liste est allumée et si tout est d'accord (code de sortie 1 s'il y a un écart)
//   node scripts/liste.mjs on      allume la liste ; refuse tant que « editeur » (nom, ville, etat) est vide dans home/site.json
//   node scripts/liste.mjs off     éteint la liste
//   node scripts/liste.mjs sync    remet tout d'accord avec home/site.json, sans changer l'interrupteur
//
// « Tout » : le bouton de l'accueil (build-home), les pages Bientôt (build-soon), la page des mentions (build-legals, qui pose
// l'éditeur), le stockage lié (kv_namespaces dans wrangler.jsonc et wrangler.preview.jsonc), .assetsignore (les deux pages ne
// sont pas servies éteintes) et sitemap.xml (elles n'y sont pas annoncées éteintes).
// Éteinte : aucun stockage lié (le Worker répond « réessaie plus tard » et ne garde rien), /soon et /fr/bientot ne sont ni
// servies ni annoncées. Rien n'est déployé par cette commande : elle ne touche que des fichiers.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readSite, writeSite, editeurComplet } from './lib/editeur.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const write = (f, s) => writeFileSync(join(ROOT, f), s);

const KV_LINE = /^([ \t]*)(\/\/ )?("kv_namespaces": \[\{ "binding": "WAITLIST" \}\],)$/m;
const IGNORE_BLOCK = /# >>> liste[^\n]*\n[\s\S]*?# <<< liste\n/;
const PAGES = [
  { loc: 'https://maptrotter.xyz/soon', fr: 'https://maptrotter.xyz/fr/bientot', en: 'https://maptrotter.xyz/soon' },
  { loc: 'https://maptrotter.xyz/fr/bientot', fr: 'https://maptrotter.xyz/fr/bientot', en: 'https://maptrotter.xyz/soon' },
];
const sitemapBlock = (p, day) => `  <url>
    <loc>${p.loc}</loc>
    <lastmod>${day}</lastmod>
    <xhtml:link rel="alternate" hreflang="fr" href="${p.fr}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${p.en}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${p.en}"/>
  </url>
`;
const sitemapRe = (loc) => new RegExp(`  <url>\\n    <loc>${loc.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}</loc>\\n[\\s\\S]*?  </url>\\n`);

function ignoreText(live) {
  const lines = live ? '' : 'soon.html\nfr/bientot.html\n';
  return `# >>> liste (écrit par scripts/liste.mjs : éteinte, les deux pages ne sont pas servies)\n${lines}# <<< liste\n`;
}

function syncFiles(live) {
  for (const f of ['wrangler.jsonc', 'wrangler.preview.jsonc']) {
    let s = read(f);
    if (!KV_LINE.test(s)) throw new Error(f + ' : la ligne kv_namespaces de la liste est introuvable');
    s = s.replace(KV_LINE, (_, sp, _c, line) => `${sp}${live ? '' : '// '}${line}`);
    write(f, s);
  }
  let ig = read('.assetsignore');
  ig = IGNORE_BLOCK.test(ig) ? ig.replace(IGNORE_BLOCK, ignoreText(live)) : ig.replace(/\n*$/, '\n') + ignoreText(live);
  write('.assetsignore', ig);

  let sm = read('sitemap.xml');
  for (const p of PAGES) sm = sm.replace(sitemapRe(p.loc), '');
  if (live) {
    const day = new Date().toISOString().slice(0, 10);
    const anchor = '  <url>\n    <loc>https://maptrotter.xyz/donnees-ouvertes</loc>';
    if (!sm.includes(anchor)) throw new Error('sitemap.xml : point d’insertion introuvable');
    sm = sm.replace(anchor, PAGES.map((p) => sitemapBlock(p, day)).join('') + anchor);
  }
  write('sitemap.xml', sm);
}

function build() {
  for (const script of ['build-home.mjs', 'build-soon.mjs', 'build-legals.mjs']) {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts', script)], { cwd: ROOT, encoding: 'utf8' });
    if (r.status !== 0) { console.error(`${script} a échoué :\n${r.stderr || r.stdout}`); process.exit(1); }
  }
}

// Ce qui est vrai dans les fichiers, pour dire s'ils sont d'accord avec l'interrupteur.
function inspect() {
  const site = readSite(ROOT);
  const kv = { jsonc: false, preview: false };
  for (const [k, f] of [['jsonc', 'wrangler.jsonc'], ['preview', 'wrangler.preview.jsonc']]) {
    const m = read(f).match(KV_LINE);
    kv[k] = !!m && !m[2];
  }
  const ig = read('.assetsignore');
  const ignored = /^soon\.html$/m.test(ig) && /^fr\/bientot\.html$/m.test(ig);
  const sm = read('sitemap.xml');
  const announced = PAGES.every((p) => sitemapRe(p.loc).test(sm));
  const home = read('index.html').includes('data-open');
  const legals = existsSync(join(ROOT, 'legals.html')) ? read('legals.html') : '';
  const legalsOk = !/Xwalk/.test(legals) && !/googleapis|tailwindcss/.test(legals);
  const legalsListe = /id="liste-attente"|id="waiting-list"/.test(legals);
  return { site, kv, ignored, announced, home, legalsOk, legalsListe };
}

function report(st) {
  const live = st.site.liste;
  const want = { kv: live, ignored: !live, announced: live, home: live };
  const gaps = [];
  if (st.kv.jsonc !== want.kv) gaps.push(`wrangler.jsonc : stockage ${st.kv.jsonc ? 'lié' : 'non lié'}`);
  if (st.kv.preview !== want.kv) gaps.push(`wrangler.preview.jsonc : stockage ${st.kv.preview ? 'lié' : 'non lié'}`);
  if (st.ignored !== want.ignored) gaps.push(`.assetsignore : les pages Bientôt sont ${st.ignored ? 'retenues' : 'servies'}`);
  if (st.announced !== want.announced) gaps.push(`sitemap.xml : les pages Bientôt sont ${st.announced ? 'annoncées' : 'absentes'}`);
  if (st.home !== want.home) gaps.push(`index.html : bouton ${st.home ? 'de la liste' : 'des guides'}`);
  if (st.legalsListe !== live) gaps.push(`legals.html : la page ${st.legalsListe ? 'parle' : 'ne parle pas'} de la liste`);
  if (!st.legalsOk) gaps.push('legals.html : « Xwalk » ou un appel extérieur y reste');
  console.log(`Liste d'attente : ${live ? 'ALLUMÉE' : 'éteinte'}`);
  console.log(`Éditeur : ${editeurComplet(st.site.editeur) ? 'renseigné' : 'vide (les pages disent « une personne physique »)'}`);
  console.log(gaps.length ? 'Écarts :\n- ' + gaps.join('\n- ') : 'Tout est d’accord.');
  return gaps.length === 0;
}

const cmd = process.argv[2];
if (cmd === 'etat') {
  process.exit(report(inspect()) ? 0 : 1);
} else if (cmd === 'on') {
  const site = readSite(ROOT);
  if (!editeurComplet(site.editeur)) {
    console.error('Refusé : « editeur » est vide dans home/site.json.\nLa liste ne s’allume pas sans dire qui écrit (RGPD art. 13(1)(a)). Renseigne\n  "editeur": { "nom": "…", "ville": "…", "etat": "…" }\npuis relance `node scripts/liste.mjs on`.');
    process.exit(1);
  }
  writeSite(ROOT, { ...site, liste: true });
  syncFiles(true);
  build();
  report(inspect());
} else if (cmd === 'off') {
  const site = readSite(ROOT);
  writeSite(ROOT, { ...site, liste: false });
  syncFiles(false);
  build();
  report(inspect());
} else if (cmd === 'sync') {
  const site = readSite(ROOT);
  if (site.liste && !editeurComplet(site.editeur)) { console.error('Refusé : liste allumée sans éditeur. Lance `off`.'); process.exit(1); }
  syncFiles(site.liste);
  build();
  report(inspect());
} else {
  console.error('usage : node scripts/liste.mjs etat | on | off | sync');
  process.exit(2);
}
