// node scripts/liste.test.mjs   (aucune dépendance ; travaille sur une copie dans un dossier temporaire, ne touche pas au dépôt)
// Prouve l'interrupteur : off ; on refusé sans éditeur ; on avec un éditeur inventé = tout est d'accord ; off = exactement les mêmes fichiers.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'liste-test-'));
const FILES = ['index.html', 'en/index.html', 'soon.html', 'fr/bientot.html', 'legals.html', 'sitemap.xml', 'wrangler.jsonc', 'wrangler.preview.jsonc', '.assetsignore', 'home/site.json'];
for (const f of FILES) { mkdirSync(dirname(join(tmp, f)), { recursive: true }); cpSync(join(REPO, f), join(tmp, f)); }
cpSync(join(REPO, 'scripts'), join(tmp, 'scripts'), { recursive: true });
for (const f of ['legals-liste.html', 'template.html', 'faq-soon-fr.json', 'faq-soon-en.json']) cpSync(join(REPO, 'home', f), join(tmp, 'home', f));

const liste = (cmd) => spawnSync(process.execPath, [join(tmp, 'scripts', 'liste.mjs'), cmd], { cwd: tmp, encoding: 'utf8' });
const read = (f) => readFileSync(join(tmp, f), 'utf8');
const snapshot = () => Object.fromEntries(FILES.map((f) => [f, read(f)]));
let n = 0;
const ok = (name) => { n += 1; console.log('  ok', n, name); };

try {
  // 0. L'état commité est éteint et d'accord.
  const start = snapshot();
  let r = liste('etat');
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /éteinte/);
  assert.equal(JSON.parse(start['home/site.json']).liste, false);
  assert.match(start['wrangler.jsonc'], /^\s*\/\/ "kv_namespaces"/m);
  assert.match(start['.assetsignore'], /^soon\.html$/m); assert.match(start['.assetsignore'], /^fr\/bientot\.html$/m);
  assert.ok(!/bientot|\/soon/.test(start['sitemap.xml']));
  assert.ok(!start['index.html'].includes('data-open'));
  assert.ok(!/Xwalk|googleapis|tailwind/.test(start['legals.html']));
  assert.ok(!/liste-attente|waiting-list|Liste d'attente|juriste/i.test(start['legals.html']), 'éteinte : aucune trace de la liste dans les mentions');
  ok('état commité : éteint, aucun stockage lié, pages Bientôt retenues et non annoncées, accueil sur « guides »');

  // 1. off : ne change rien (idempotent).
  r = liste('off'); assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snapshot(), start);
  ok('off sur une liste éteinte : aucun fichier ne change');

  // 2. on sans éditeur : refusé, dit pourquoi, rien ne change.
  r = liste('on');
  assert.equal(r.status, 1); assert.match(r.stderr, /editeur/);
  assert.deepEqual(snapshot(), start);
  ok('on refusé tant que « editeur » est vide, avec la raison, et rien n’a changé');

  // 2 bis. un éditeur incomplet est refusé aussi.
  writeFileSync(join(tmp, 'home/site.json'), JSON.stringify({ liste: false, editeur: { nom: 'Test Inventé', ville: '', etat: 'X' } }));
  r = liste('on'); assert.equal(r.status, 1);
  ok('éditeur incomplet (ville vide) : refusé');

  // 3. on avec un éditeur inventé : tout est d'accord.
  writeFileSync(join(tmp, 'home/site.json'), JSON.stringify({ liste: false, editeur: { nom: 'Test Inventé', ville: 'Villetest', etat: 'Australie-Occidentale' } }, null, 2) + '\n');
  r = liste('on'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /ALLUMÉE/); assert.match(r.stdout, /Tout est d’accord/);
  assert.equal(JSON.parse(read('home/site.json')).liste, true);
  assert.match(read('wrangler.jsonc'), /^\s*"kv_namespaces": \[\{ "binding": "WAITLIST" \}\],$/m);
  assert.match(read('wrangler.preview.jsonc'), /^\s*"kv_namespaces": \[\{ "binding": "WAITLIST" \}\],$/m);
  assert.ok(!/^soon\.html$/m.test(read('.assetsignore')) && !/^fr\/bientot\.html$/m.test(read('.assetsignore')));
  assert.match(read('sitemap.xml'), /<loc>https:\/\/maptrotter\.xyz\/soon<\/loc>/); assert.match(read('sitemap.xml'), /<loc>https:\/\/maptrotter\.xyz\/fr\/bientot<\/loc>/);
  assert.ok(read('index.html').includes('data-open') && read('index.html').includes('Préviens-moi au lancement'));
  assert.ok(read('en/index.html').includes('Tell me when it launches'));
  const lg = read('legals.html');
  assert.ok(lg.includes('Test Inventé, qui édite Maptrotter, à Villetest, Australie-Occidentale.'));
  assert.ok(lg.includes('Test Inventé, who publishes Maptrotter, in Villetest, Western Australia.'));
  assert.ok(!/personne physique/.test(lg.match(/<!--ed:qui-->[\s\S]*?<!--\/ed-->/)[0]));
  assert.ok(lg.includes('id="liste-attente"') && lg.includes('id="waiting-list"') && !/juriste/.test(lg));
  ok('on avec un éditeur inventé : site.json, kv des deux wrangler, .assetsignore, sitemap, bouton de l’accueil (fr et en) et mentions, tout d’accord');

  // 4. off : exactement les mêmes fichiers qu'au départ (hors site.json, qui garde l'éditeur inventé).
  r = liste('off'); assert.equal(r.status, 0, r.stderr);
  const back = snapshot();
  for (const f of FILES) {
    if (f === 'home/site.json') continue;
    if (f === 'legals.html') continue; // porte l'éditeur inventé, vérifié plus bas
    assert.equal(back[f], start[f], f + ' diffère après off');
  }
  assert.equal(JSON.parse(back['home/site.json']).liste, false);
  ok('off : accueil, pages Bientôt, sitemap, wrangler et .assetsignore reviennent octet pour octet à l’état de départ');

  // 4 bis. etat compte un écart si les mentions parlent de la liste éteinte, ou n'en parlent pas allumée.
  writeFileSync(join(tmp, 'legals.html'), read('legals.html').replace('<!--q18-->', '<!--q18--><section id="liste-attente"></section>'));
  r = liste('etat'); assert.equal(r.status, 1); assert.match(r.stdout, /legals.html : la page parle de la liste/);
  r = liste('sync'); assert.equal(r.status, 0, r.stderr);
  writeFileSync(join(tmp, 'home/site.json'), JSON.stringify({ liste: true, editeur: { nom: 'Test Inventé', ville: 'Villetest', etat: 'Australie-Occidentale' } }));
  r = liste('sync'); r = liste('etat'); assert.equal(r.status, 0, r.stdout);
  writeFileSync(join(tmp, 'legals.html'), read('legals.html').replace(/<!--q18-->[\s\S]*<!--\/q18-->/, '<!--q18--><!--/q18-->'));
  r = liste('etat'); assert.equal(r.status, 1); assert.match(r.stdout, /ne parle pas de la liste/);
  r = liste('off'); assert.equal(r.status, 0, r.stderr);
  ok('etat : écart compté si les mentions parlent de la liste éteinte, ou n’en parlent pas allumée');

  // 5. éditeur retiré : la page des mentions revient exactement à l'état de départ.
  writeFileSync(join(tmp, 'home/site.json'), '{\n  "liste": false,\n  "editeur": null\n}\n');
  r = liste('sync'); assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snapshot(), start);
  ok('éditeur vidé puis sync : tous les fichiers, mentions comprises, sont identiques à ceux de départ');
} finally {
  rmSync(tmp, { recursive: true, force: true });
  assert.ok(!existsSync(tmp));
}
console.log(`interrupteur : ${n} groupes de tests passés`);
