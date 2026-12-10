// La liste d'attente, côté exploitation (CH12 item 11). Aucune adresse n'est jamais affichée.
//
//   node scripts/waitlist.mjs count                     le nombre d'inscrits, rien d'autre
//   node scripts/waitlist.mjs remove <adresse>          retire une adresse (une personne qui le demande à contact@maptrotter.xyz)
//
// Options :
//   --dry     n'appelle rien : montre seulement la commande wrangler qui serait lancée
//   --local   le KV local de `wrangler dev` (essais) ; sans cette option : le vrai KV, chez Cloudflare (`wrangler login` fait)
//   --id <id> l'identifiant du KV (si wrangler.jsonc n'a pas encore le sien) ; sinon la liaison WAITLIST de wrangler.jsonc
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const dry = flag('--dry');
const local = flag('--local');
let id = null;
{ const i = args.indexOf('--id'); if (i >= 0) { id = args[i + 1]; args.splice(i, 2); } }
const [cmd, address] = args;

const usage = () => { console.error('usage : node scripts/waitlist.mjs count | remove <adresse>   [--dry] [--local] [--id <kv>]'); process.exit(2); };
if (cmd !== 'count' && cmd !== 'remove') usage();

const target = id ? ['--namespace-id', id] : ['--binding', 'WAITLIST'];
const where = local ? ['--local'] : ['--remote'];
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
