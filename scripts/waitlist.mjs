// La liste d'attente, côté exploitation (CH12 item 11). Aucune adresse n'est jamais affichée.
//
//   node scripts/waitlist.mjs count                     le nombre d'inscrits, rien d'autre
//   node scripts/waitlist.mjs remove <adresse>          retire une adresse (une personne qui le demande à contact@maptrotter.xyz)
//   node scripts/waitlist.mjs purge --sent AAAA-MM-JJ   efface TOUTE la liste, 30 jours après le message de sortie envoyé ce jour-là
//                                                       (« effacée 30 jours après ce message », legals partie 18). Par défaut : un
//                                                       essai (dit seulement ce qui serait fait, n'appelle rien) ; `--go` pour agir.
//                                                       Refuse tant que les 30 jours ne sont pas passés. N'affiche jamais une adresse.
//
// Options :
//   --dry     n'appelle rien : montre seulement la commande wrangler qui serait lancée
//   --local   le KV local de `wrangler dev` (essais) ; sans cette option : le vrai KV, chez Cloudflare (`wrangler login` fait)
//   --id <id> l'identifiant du KV (si wrangler.jsonc n'a pas encore le sien) ; sinon la liaison WAITLIST de wrangler.jsonc
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const dry = flag('--dry');
const go = flag('--go');
const local = flag('--local');
let id = null;
{ const i = args.indexOf('--id'); if (i >= 0) { id = args[i + 1]; args.splice(i, 2); } }
let sent = null;
{ const i = args.indexOf('--sent'); if (i >= 0) { sent = args[i + 1]; args.splice(i, 2); } }
const [cmd, address] = args;

const usage = () => { console.error('usage : node scripts/waitlist.mjs count | remove <adresse> | purge --sent AAAA-MM-JJ [--go]   [--dry] [--local] [--id <kv>]'); process.exit(2); };
if (cmd !== 'count' && cmd !== 'remove' && cmd !== 'purge') usage();

const target = id ? ['--namespace-id', id] : ['--binding', 'WAITLIST'];
const where = local ? ['--local'] : ['--remote'];

// ---- purge : tout effacer, 30 jours après le message de sortie ------------------------------------------------------
if (cmd === 'purge') {
  if (!sent || !/^\d{4}-\d{2}-\d{2}$/.test(sent) || Number.isNaN(Date.parse(sent + 'T00:00:00Z'))) usage();
  const DELAY_DAYS = 30;
  const earliest = new Date(Date.parse(sent + 'T00:00:00Z') + DELAY_DAYS * 86400e3);
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const wait = Math.ceil((earliest - today) / 86400e3);
  console.log(`Message de sortie : ${sent}. Effacement permis à partir du ${earliest.toISOString().slice(0, 10)}.`);
  if (wait > 0) {
    console.log(`Trop tôt : encore ${wait} jour(s). Rien n'est effacé.`);
    process.exit(go ? 1 : 0);
  }
  if (!go) {
    console.log('ESSAI (par défaut), rien n’est appelé. Avec --go, ce script :');
    console.log('  1. liste les clés « email: » du KV (' + (local ? 'local' : 'distant') + ') ;');
    console.log('  2. les efface toutes avec « wrangler kv bulk delete » (un fichier temporaire de clés, supprimé ensuite) ;');
    console.log('  3. relit la liste et dit le nombre restant (0 attendu).');
    console.log('Relance avec --go pour agir.');
    process.exit(0);
  }
  const bin0 = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!existsSync(bin0)) { console.error('wrangler absent : lance `npm install` dans ce dépôt.'); process.exit(1); }
  const target0 = id ? ['--namespace-id', id] : ['--binding', 'WAITLIST'];
  const where0 = local ? ['--local'] : ['--remote'];
  const run = (a) => spawnSync(process.execPath, [bin0, ...a], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const keysOf = () => {
    const r = run(['kv', 'key', 'list', ...target0, ...where0, '--prefix', 'email:']);
    if (r.status !== 0) { console.error('wrangler a échoué (liste).'); process.exit(1); }
    try { return JSON.parse(r.stdout.slice(r.stdout.indexOf('['))).map((k) => k.name); } catch { console.error('Réponse de wrangler illisible.'); process.exit(1); }
  };
  const names = keysOf();
  console.log(names.length + ' adresse(s) à effacer.');
  if (names.length) {
    const dir = mkdtempSync(join(tmpdir(), 'liste-purge-'));
    const file = join(dir, 'cles.json');
    try {
      writeFileSync(file, JSON.stringify(names));
      const r = run(['kv', 'bulk', 'delete', file, ...target0, ...where0, '--force']);
      if (r.status !== 0) { console.error('wrangler a échoué (effacement).'); process.exit(1); }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log('Restantes après l’effacement : ' + keysOf().length);
  process.exit(0);
}

let wrangler;
if (cmd === 'count') {
  wrangler = ['kv', 'key', 'list', ...target, ...where, '--prefix', 'email:'];
} else {
  if (!address || !address.includes('@')) usage();
  wrangler = ['kv', 'key', 'delete', ...target, ...where, 'email:' + address.trim().toLowerCase()];
}

if (dry) {
  console.log('essai, rien n’est appelé. Commande :');
  console.log('  npx wrangler ' + wrangler.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' '));
  process.exit(0);
}

const bin = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
if (!existsSync(bin)) { console.error('wrangler absent : lance `npm install` dans ce dépôt.'); process.exit(1); }
const r = spawnSync(process.execPath, [bin, ...wrangler], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (r.status !== 0) {
  // La sortie de wrangler n'est pas relayée en entier : une erreur de `kv key list` ne contient pas d'adresse, mais on ne prend aucun risque.
  const msg = (r.stderr || r.stdout || '').split('\n').filter((l) => !l.includes('@')).slice(0, 6).join('\n');
  console.error(msg || 'wrangler a échoué.');
  process.exit(1);
}
if (cmd === 'count') {
  const start = r.stdout.indexOf('[');
  let keys;
  try { keys = JSON.parse(r.stdout.slice(start)); } catch { console.error('Réponse de wrangler illisible.'); process.exit(1); }
  console.log(keys.length);
} else {
  console.log('Retirée (si elle y était).');
}
