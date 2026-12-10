// node worker/waitlist.test.mjs   (aucune dépendance ; aucune adresse réelle : test@example.com)
import assert from 'node:assert/strict';
import { handleWaitlist, WAITLIST_TTL_SECONDS } from './waitlist.js';
import { resetRateLimit } from './core.js';

const store = new Map();
const puts = [];
const kv = {
  get: async (k) => store.get(k) ?? null,
  put: async (k, v, opts) => { puts.push({ k, opts }); store.set(k, v); },
};
const env = { WAITLIST: kv };
const post = (body, headers = {}, e = env) =>
  handleWaitlist(new Request('https://maptrotter.xyz/api/waitlist', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body,
  }), e);
const json = { accept: 'application/json' };
let n = 0;
const ok = (name) => { n += 1; console.log('  ok', n, name); };

// 1. Une inscription : redirigée sans JavaScript, adresse en minuscules, langue gardée.
resetRateLimit();
let r = await post('email=Test%40Example.com&consent=1&lang=fr&website=');
assert.equal(r.status, 303); assert.match(r.headers.get('location'), /\/fr\/bientot#merci$/);
assert.ok(store.has('email:test@example.com'));
const saved = JSON.parse(store.get('email:test@example.com'));
assert.equal(saved.lang, 'fr'); assert.equal(saved.adult, true);
assert.deepEqual(Object.keys(saved).sort(), ['adult', 'at', 'lang']); // ni IP, ni agent, rien d'autre
ok('inscription, sans JavaScript : 303 vers #merci');

// 2. Durée de vie : 18 mois posés sur chaque inscription.
assert.equal(puts.at(-1).opts.expirationTtl, WAITLIST_TTL_SECONDS);
assert.equal(WAITLIST_TTL_SECONDS, 548 * 86400);
ok('expirationTtl de 18 mois posé');

// 3. Champ piège : même réponse, rien rangé.
r = await post('email=a%40b.co&consent=1&lang=en&website=bot');
assert.match(r.headers.get('location'), /\/soon#merci$/); assert.ok(!store.has('email:a@b.co'));
ok('champ piège : faux succès, rien rangé');

// 4. Adresse invalide, case non cochée : ancre d'erreur, rien rangé.
r = await post('email=pas-un-email&consent=1&lang=en');
assert.match(r.headers.get('location'), /\/soon#erreur-email$/);
r = await post('email=x%40y.com&lang=en');
assert.match(r.headers.get('location'), /#erreur-case$/); assert.ok(!store.has('email:x@y.com'));
ok('adresse invalide et case non cochée refusées');

// 5. Origine étrangère, méthode, type, taille.
r = await post('email=x%40y.com&consent=1', { origin: 'https://evil.example' });
assert.equal(r.status, 403);
r = await handleWaitlist(new Request('https://maptrotter.xyz/api/waitlist'), env);
assert.equal(r.status, 405);
r = await post('email=x%40y.com&consent=1', { 'content-type': 'application/json' });
assert.equal(r.status, 415);
r = await post('x='.padEnd(3000, 'a'));
assert.equal(r.status, 413);
ok('origine, méthode, type et taille refusés');

// 6. Réponse JSON quand la page appelle par fetch.
r = await post('email=json%40example.com&consent=1&lang=en', json);
assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /application\/json/);
assert.deepEqual(await r.json(), { ok: true });
r = await post('email=nope&consent=1&lang=en', json);
assert.equal(r.status, 400); assert.deepEqual(await r.json(), { ok: false, error: 'email' });
r = await post('email=json%40example.com&lang=en', json);
assert.equal(r.status, 400); assert.deepEqual(await r.json(), { ok: false, error: 'consent' });
ok('réponses JSON : succès, adresse, case');

// 7. Adresse déjà là : même réponse, un seul rangement, date d'origine gardée (la durée de vie ne se renouvelle pas).
resetRateLimit();
const before = puts.length; const at = store.get('email:json@example.com');
r = await post('email=JSON%40example.com&consent=1&lang=en', json);
assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true });
assert.equal(puts.length, before); assert.equal(store.get('email:json@example.com'), at);
ok('adresse déjà là : même réponse, rien de réécrit');

// 8. Débit : 5 par minute et par visiteur, la sixième est refusée ; un autre visiteur passe.
resetRateLimit();
const ip = (a) => ({ 'cf-connecting-ip': a, ...json });
for (let i = 0; i < 5; i += 1) {
  r = await post(`email=r${i}%40example.com&consent=1&lang=en`, ip('203.0.113.7'));
  assert.equal(r.status, 200, 'demande ' + (i + 1));
}
r = await post('email=r9%40example.com&consent=1&lang=en', ip('203.0.113.7'));
assert.equal(r.status, 429); assert.deepEqual(await r.json(), { ok: false, error: 'rate' }); assert.equal(r.headers.get('retry-after'), '60');
assert.ok(!store.has('email:r9@example.com'));
r = await post('email=other%40example.com&consent=1&lang=en', ip('203.0.113.8'));
assert.equal(r.status, 200);
ok('débit : la sixième demande de la minute est refusée (429), un autre visiteur passe');

// 9. La liaison WAITLIST_LIMITER refuse aussi.
resetRateLimit();
r = await post('email=lim%40example.com&consent=1&lang=en', ip('203.0.113.9'), { ...env, WAITLIST_LIMITER: { limit: async () => ({ success: false }) } });
assert.equal(r.status, 429);
ok('liaison WAITLIST_LIMITER : refus honoré');

// 10. KV absent : « Réessaie plus tard », jamais un faux succès.
resetRateLimit();
r = await post('email=down%40example.com&consent=1&lang=en', json, {});
assert.equal(r.status, 503); assert.deepEqual(await r.json(), { ok: false, error: 'down' });
r = await post('email=down%40example.com&consent=1&lang=fr', {}, {});
assert.equal(r.status, 303); assert.match(r.headers.get('location'), /\/fr\/bientot#plus-tard$/);
r = await post('email=down%40example.com&consent=1&lang=en', json, { WAITLIST: { get: async () => null, put: async () => { throw new Error('KV'); } } });
assert.equal(r.status, 503);
ok('KV absent ou en panne : 503, jamais un succès');

console.log(`waitlist : ${n} groupes de tests passés`);
