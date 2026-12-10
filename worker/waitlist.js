// Liste d'attente : POST /api/waitlist (formulaire de l'accueil, de /soon et de /fr/bientot).
//
// Stockage : un KV Cloudflare lié sous le nom WAITLIST (clé « email:<adresse en minuscules> »).
// Ce qu'on garde : l'adresse, la date, la langue, et le fait que la personne a dit avoir 18 ans ou plus.
// Jamais l'adresse IP ni l'agent utilisateur. Chaque inscription expire seule après 18 mois (`expirationTtl`).
// Plafond de débit : 5 demandes par minute et par visiteur (clé = adresse hachée, jamais en clair), avec la liaison
// WAITLIST_LIMITER si elle est posée, et le compteur d'instance dans tous les cas.
//
// Deux façons de répondre :
//   - la page appelle par `fetch` avec `Accept: application/json` : une réponse JSON { ok, error? } ;
//   - un formulaire sans JavaScript : un 303 vers la page, avec une ancre (#merci, #erreur-email, #erreur-case, #plus-tard).
// Une adresse déjà inscrite reçoit la même réponse qu'une nouvelle : on ne révèle pas qui est inscrit.

import { overLimit } from './core.js';

export const WAITLIST_LIMIT_PER_MINUTE = 5;
export const WAITLIST_TTL_SECONDS = 548 * 86400; // 18 mois
const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[^\s@<>()"',;:]{2,}$/;

const noStore = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };

function reply(request, lang, status, error) {
  const wantsJson = (request.headers.get('accept') || '').includes('application/json');
  if (wantsJson) {
    const body = status === 200 ? { ok: true } : { ok: false, error };
    const headers = { 'content-type': 'application/json; charset=utf-8', ...noStore };
    if (status === 429) headers['retry-after'] = '60';
    return new Response(JSON.stringify(body), { status, headers });
  }
  const base = lang === 'fr' ? '/fr/bientot' : '/soon';
  const hash = { email: '#erreur-email', consent: '#erreur-case', rate: '#plus-tard', down: '#plus-tard' }[error] || '#merci';
  return new Response(null, { status: 303, headers: { location: new URL(base + hash, request.url).toString(), ...noStore } });
}

export async function handleWaitlist(request, env, { now } = {}) {
  if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST', ...noStore } });
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/x-www-form-urlencoded')) return new Response('Unsupported Media Type', { status: 415, headers: noStore });
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return new Response('Forbidden', { status: 403, headers: noStore });

  // La langue sert à choisir la page de retour ; elle se lit avant le reste, mais ne dit rien de plus.
  const raw = await request.text();
  if (raw.length > 2048) return new Response('Payload Too Large', { status: 413, headers: noStore });
  const form = new URLSearchParams(raw);
  const lang = form.get('lang') === 'fr' ? 'fr' : 'en';

  if (await overLimit(request, env, { limiter: env.WAITLIST_LIMITER || null, now, scope: 'waitlist', max: WAITLIST_LIMIT_PER_MINUTE })) {
    return reply(request, lang, 429, 'rate');
  }

  // Champ piège : un humain ne le remplit pas. Même réponse qu'un succès, rien n'est stocké.
  if (form.get('website')) return reply(request, lang, 200);

  // Pas de KV lié : une réponse honnête, jamais un faux succès.
  if (!env.WAITLIST || typeof env.WAITLIST.put !== 'function') return reply(request, lang, 503, 'down');

  const email = (form.get('email') || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return reply(request, lang, 400, 'email');
  if (form.get('consent') !== '1') return reply(request, lang, 400, 'consent');

  const key = 'email:' + email;
  try {
    if (!(await env.WAITLIST.get(key))) {
      await env.WAITLIST.put(key, JSON.stringify({ at: (now || new Date()).toISOString(), lang, adult: true }), { expirationTtl: WAITLIST_TTL_SECONDS });
    }
  } catch {
    return reply(request, lang, 503, 'down');
  }
  return reply(request, lang, 200);
}
