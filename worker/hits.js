// Maptrotter — compteurs du Worker de partage (CH12 item 24, CH14 item 45, CH04 item 56).
// Logique pure, sans import Cloudflare : testable sous Node (`npm run test:share-worker-hits`).
//
// Règles :
// - une seule fonction (`classifyVisitor`) dit robot ou humain ; sa liste est celle de `agent_is_robot`
//   (supabase/migrations/20261208081000_ch14_item45_guest_views.sql), un test vérifie qu'elles concordent ;
// - HEAD, prélecture et absence d'agent ne sont jamais un humain ;
// - rien ne compte sans la clé du Worker (`x-mt-worker-key`) : `note_share_hit` et `note_guest_view` ne croient
//   l'appareil envoyé que porté par elle (migrations 20261208143000 et 20261208190000) ;
// - l'appareil est un HMAC du jour sur l'adresse seule, IPv6 ramenée à son /64 (la règle de la voie directe,
//   `api_guard.normalize_ip`) : changer de navigateur ou d'adresse dans son /64 n'ajoute personne ;
// - l'adresse ne quitte jamais le Worker ; l'agent du visiteur part vers `note_guest_view` seulement (`p_agent`), qui
//   le lit pour écarter un robot et ne le range jamais ; aucune des deux RPC ne range une adresse ni un agent ;
// - tout se passe en `waitUntil`, une erreur est avalée, la page ne dépend de rien.

// Mêmes mots, même ordre que `agent_is_robot`.
export const ROBOT_WORDS = [
  'bot', 'crawl', 'spider', 'slurp', 'scrap', 'preview', 'fetch', 'externalhit', 'externalagent', 'facebot',
  'whatsapp', 'mastodon', 'cardyb', 'embedly', 'iframely', 'vkshare', 'googleother', 'google-inspectiontool',
  'mediapartners', 'lighthouse', 'headless', 'phantomjs', 'puppeteer', 'playwright', 'selenium', 'ia_archiver',
  'chatgpt', 'perplexity', 'claude', 'curl', 'wget', 'python', 'go-http-client', 'java/', 'libwww', 'httpclient',
  'axios', 'undici', 'postman', 'insomnia', 'httpie',
];
const ROBOT_RE = new RegExp(`(${ROBOT_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})`);

/** Comme `agent_is_robot` : 512 premiers signes, casse ignorée, « cubot » retiré. Vide : faux (voir classifyVisitor). */
export function agentIsRobot(agent) {
  const a = String(agent ?? '').trim().slice(0, 512).toLowerCase().replaceAll('cubot', '');
  return ROBOT_RE.test(a);
}

/**
 * La seule fonction qui sépare un robot d'un humain.
 * Rend 'robot' (aperçu, indexation, outil), 'human' (un navigateur qui ouvre la page) ou 'skip' (HEAD, prélecture,
 * ou aucun agent : ne compte pour personne).
 */
export function classifyVisitor(request) {
  if (request.method !== 'GET') return 'skip';
  const h = request.headers;
  const purpose = `${h.get('purpose') || ''} ${h.get('sec-purpose') || ''} ${h.get('x-purpose') || ''} ${h.get('x-moz') || ''}`.toLowerCase();
  if (/prefetch|prerender|preview/.test(purpose)) return 'skip';
  const agent = (h.get('user-agent') || '').trim();
  if (!agent) return 'skip';
  return agentIsRobot(agent) ? 'robot' : 'human';
}

const SHARE_CODE_RE = /^[A-Za-z0-9_-]{4,40}$/;
/** Le code d'un partage dans `/share/<code>`, ou null. */
export function shareCodeFrom(pathname) {
  const parts = String(pathname || '').split('/').filter(Boolean);
  if (parts[0] !== 'share' || parts.length !== 2) return null;
  let c = parts[1];
  try { c = decodeURIComponent(c); } catch { return null; }
  return SHARE_CODE_RE.test(c) ? c : null;
}

const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** Les huit groupes d'une adresse IPv6 (forme abrégée acceptée, IPv4 finale comprise), ou null. */
function ipv6Groups(raw) {
  let s = raw.toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  let tail = [];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    if (!IPV4_RE.test(v4[1])) return null;
    const b = v4[1].split('.').map(Number);
    tail = [((b[0] << 8) | b[1]).toString(16), ((b[2] << 8) | b[3]).toString(16)];
    s = s.slice(0, -v4[1].length);
    if (s.endsWith(':') && !s.endsWith('::')) s = s.slice(0, -1);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const part = (x) => (x ? x.split(':') : []);
  const head = part(halves[0]);
  const back = halves.length === 2 ? part(halves[1]) : [];
  const given = head.length + back.length + tail.length;
  if (halves.length === 1 ? given !== 8 : given > 7) return null;
  const groups = [...head, ...Array(8 - given).fill('0'), ...back, ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

/**
 * L'adresse comme la compte la voie directe (`api_guard.normalize_ip`, migration 20261208143000) : IPv4 entière ;
 * IPv6 ramenée à son /64 (le bloc d'un abonné ou d'un téléphone) ; une IPv4 écrite en IPv6 (`::ffff:a.b.c.d`) entière ;
 * illisible : ses 64 premiers signes ; absente : null (rien ne compte).
 */
export function normalizeAddress(raw) {
  const v = String(raw ?? '').trim();
  if (!v) return null;
  if (IPV4_RE.test(v)) return v;
  if (v.includes(':')) {
    const g = ipv6Groups(v);
    if (g) {
      const mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
      if (mapped) return `::ffff:${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
      return `${g.slice(0, 4).map((x) => x.toString(16)).join(':')}::/64`;
    }
  }
  return v.slice(0, 64);
}

const b64url = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

/**
 * Appareil du jour : base64url de HMAC-SHA256(secret, jour UTC ‖ adresse normalisée). Ni l'agent (changer de
 * navigateur n'ajoute personne), ni l'adresse entière d'un /64 (changer d'adresse dans son bloc non plus). Un réseau
 * partagé compte moins, jamais plus. Jamais rangé en clair ; rend null sans adresse.
 */
export async function deviceId(secret, address, now = new Date()) {
  const addr = normalizeAddress(address);
  if (!addr) return null;
  const day = now.toISOString().slice(0, 10);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(`${day}\u0000${addr}`)));
}

const rpc = (env, name, body, extra, fetchImpl) =>
  fetchImpl(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      'content-type': 'application/json',
      ...extra,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(2000),
  });

/**
 * Compte une ouverture. Ne lève jamais, n'attend rien de la page : `waitUntil(promesse)` reçoit la seule promesse en vol.
 * Rend true si la vue de ce visiteur part vers `note_guest_view` (la page met alors `via=page` sur son bouton
 * « Ouvrir » : l'app ouverte depuis lui ne recompte pas ce repère ce jour-là ; relecture du 8 déc., ligne 4).
 * Variables : SUPABASE_URL, SUPABASE_ANON_KEY ;
 *  - GUEST_VIEW_WORKER_KEY (secret : la clé du Worker, valeur d'`x-mt-worker-key` ; son empreinte est posée au registre
 *    pour `note_guest_view` et pour `note_share_hit`) : sans elle, aucun appel ;
 *  - GUEST_VIEW_DEVICE_SECRET (secret : clé du HMAC de l'appareil) : sans elle, ni `open_web` ni vue invitée ;
 *  - SHARE_HITS === '1' : les ouvertures de `/share/<code>` partent vers `note_share_hit`.
 */
export function noteVisit(request, env, target, { waitUntil, fetchImpl = fetch, now = new Date() } = {}) {
  let guestView = false;
  try {
    if (!waitUntil || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.GUEST_VIEW_WORKER_KEY) return false;
    const who = classifyVisitor(request);
    if (who === 'skip') return false;
    const keyed = { 'x-mt-worker-key': env.GUEST_VIEW_WORKER_KEY };
    const code = env.SHARE_HITS === '1' ? shareCodeFrom(new URL(request.url).pathname) : null;
    const isMarker = who === 'human' && target?.scope === 'marker';
    const address = normalizeAddress(request.headers.get('cf-connecting-ip'));
    // Un seul HMAC par requête, pour les deux compteurs.
    const device = who === 'human' && (code || isMarker) && env.GUEST_VIEW_DEVICE_SECRET && address
      ? deviceId(env.GUEST_VIEW_DEVICE_SECRET, address, now)
      : null;
    const calls = [];

    if (code && who === 'robot') {
      calls.push(rpc(env, 'note_share_hit', { p_code: code, p_kind: 'preview' }, keyed, fetchImpl));
    } else if (code && device) {
      calls.push(device.then((d) => rpc(env, 'note_share_hit', { p_code: code, p_kind: 'open_web', p_device: d }, keyed, fetchImpl)));
    }

    if (isMarker && device) {
      const agent = request.headers.get('user-agent') || '';
      calls.push(device.then((d) => rpc(env, 'note_guest_view',
        { p_target_type: 'marker', p_target_id: target.key, p_device: d, p_agent: agent }, keyed, fetchImpl)));
      guestView = true;
    }
    if (calls.length) waitUntil(Promise.allSettled(calls).then(() => undefined));
  } catch {
    // Rien ne doit gêner la page.
  }
  return guestView;
}
