// node worker/waitlist.test.mjs   (aucune dépendance ; aucune adresse réelle : test@example.com)
import assert from 'node:assert/strict';
import { handleWaitlist, WAITLIST_TTL_SECONDS } from './waitlist.js';
import { resetRateLimit } from './core.js';
import { CONSENT_VERSION } from '../scripts/lib/liste.mjs';

const store = new Map();
const puts = [];
const calls = [];
const kv = {
  get: async (k) => { calls.push('get'); return store.get(k) ?? null; },
  put: async (k, v, opts) => { calls.push('put'); puts.push({ k, opts }); store.set(k, v); },
  delete: async (k) => { calls.push('delete'); store.delete(k); },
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
assert.equal(saved.lang, 'fr'); assert.equal(saved.v, 1); assert.equal(CONSENT_VERSION, 1);
assert.ok(!('adult' in saved));
assert.deepEqual(Object.keys(saved).sort(), ['at', 'lang', 'v']); // ni IP, ni agent, rien d'autre
ok('inscription, sans JavaScript : 303 vers #merci ; v: 1 (la version de la phrase cochée), plus de adult');

// 2. Durée de vie : 18 mois posés sur chaque inscription.
assert.equal(WAITLIST_TTL_SECONDS, 548 * 86400);
const firstAt = Date.parse(saved.at) / 1000;
assert.ok(Math.abs(puts.at(-1).opts.expiration - (firstAt + WAITLIST_TTL_SECONDS)) <= 1);
ok('expiration posée à 18 mois après la première inscription');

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

// 7. Adresse déjà là : même réponse, même travail (une lecture, une écriture), date et version d'origine gardées,
//    expiration calculée sur la date d'origine (elle ne se renouvelle pas).
resetRateLimit();
{
  const day = (n) => new Date(Date.UTC(2027, 0, 1) + n * 86400e3);
  const e2 = { WAITLIST: kv };
  calls.length = 0;
  r = await post('email=same%40example.com&consent=1&lang=en', json, e2); // neuve (heure réelle : l'origine est posée à la main plus bas)
  const newCalls = calls.slice();
  store.set('email:same@example.com', JSON.stringify({ at: day(0).toISOString(), lang: 'fr', v: 1 }));
  calls.length = 0; puts.length = 0;
  r = await handleWaitlist(new Request('https://maptrotter.xyz/api/waitlist', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...json }, body: 'email=SAME%40example.com&consent=1&lang=en',
  }), e2, { now: day(100) });
  assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(calls, newCalls, 'même suite d’appels au stockage pour une adresse neuve et une adresse déjà là');
  assert.deepEqual(calls, ['get', 'put']);
  assert.equal(JSON.parse(store.get('email:same@example.com')).at, day(0).toISOString());
  assert.equal(JSON.parse(store.get('email:same@example.com')).lang, 'fr');
  assert.equal(puts[0].opts.expiration, Math.floor(day(0).getTime() / 1000) + WAITLIST_TTL_SECONDS);
}
ok('adresse déjà là : même réponse, même travail (get puis put), date, langue et version d’origine gardées, expiration non renouvelée');

// 7 bis. Se retirer : adresse présente et absente donnent la même réponse, même travail, sans case à cocher.
resetRateLimit();
store.set('email:gone@example.com', JSON.stringify({ at: new Date().toISOString(), lang: 'en', v: 1 }));
calls.length = 0;
r = await post('email=gone%40example.com&action=remove&lang=en', json);
const presentCalls = calls.slice(); const presentBody = await r.json();
assert.equal(r.status, 200); assert.deepEqual(presentBody, { ok: true, removed: true });
assert.ok(!store.has('email:gone@example.com'));
calls.length = 0;
r = await post('email=never%40example.com&action=remove&lang=en', json);
assert.equal(r.status, 200); assert.deepEqual(await r.json(), presentBody);
assert.deepEqual(calls, presentCalls); assert.deepEqual(calls, ['delete']);
r = await post('email=gone%40example.com&action=remove&lang=fr');
assert.equal(r.status, 303); assert.match(r.headers.get('location'), /\/fr\/bientot#retiree$/);
r = await post('email=pas-un-email&action=remove&lang=en', json);
assert.equal(r.status, 400); // le contrôle de l'adresse ne dit rien de qui est inscrit
r = await post('email=x%40y.com&action=remove&lang=en', json, {});
assert.equal(r.status, 503); // éteinte : honnête
ok('retrait : adresse présente ou absente = même réponse et même travail, sans case, 303 vers #retiree sans JavaScript');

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

// 10. KV absent (liste éteinte) : « Réessaie plus tard », jamais un faux succès, et rien de gardé.
resetRateLimit();
{
  const rien = [];
  const closed = { WAITLIST: undefined, __rien: rien };
  r = await post('email=down%40example.com&consent=1&lang=en', json, closed);
  assert.equal(r.status, 503); assert.deepEqual(await r.json(), { ok: false, error: 'down' });
  assert.ok(!store.has('email:down@example.com'));
}
r = await post('email=down%40example.com&consent=1&lang=en', json, {});
assert.equal(r.status, 503); assert.deepEqual(await r.json(), { ok: false, error: 'down' });
r = await post('email=down%40example.com&consent=1&lang=fr', {}, {});
assert.equal(r.status, 303); assert.match(r.headers.get('location'), /\/fr\/bientot#plus-tard$/);
r = await post('email=down%40example.com&consent=1&lang=en', json, { WAITLIST: { get: async () => null, put: async () => { throw new Error('KV'); } } });
assert.equal(r.status, 503);
ok('KV absent ou en panne : 503, jamais un succès');

console.log(`waitlist : ${n} groupes de tests passés`);
