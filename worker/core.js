// Maptrotter — pages de repli des liens partagés (/share, /map, /profile, /@…)
// Logique pure, sans import Cloudflare : testable sous Node (`node worker/test.mjs`).
// L'entrée du Worker est `share-fallback.js`.
//
// Règles de vie privée (contrat CH12 item 2) :
// - aucune position, aucune distance, aucun identifiant de créateur dans la page ;
// - la RPC n'est appelée que si PREVIEW_RPC === "1" (RPC anonyme dédiée, CH04) ;
// - sa réponse est re-filtrée ici par liste blanche, même si le serveur renvoie plus ;
// - les jetons d'invitation ne vont que dans le lien vers l'app, jamais dans le texte,
//   l'URL canonique ou les balises Open Graph.

import { noteVisit, normalizeAddress, deviceId } from './hits.js';

export const ANDROID_PACKAGE = 'com.xwalk.maptrotter';
export const APP_SCHEME = 'maptrotter';
const DEFAULT_PLAY_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Même règle que `resolve_at_name` (supabase/migrations/20261120190000_door_names.sql).
const HANDLE_RE = /^[A-Za-z0-9_]{3,20}$/;
const TOKEN_RE = /^[A-Za-z0-9._~-]{1,200}$/;
// `ref` (relecture du 8 déc., lot de nuit 2, ligne 12) : le code de partage (CH04 item 54, 10 signes de Crockford, lu
// comme `share_code_normalize` : minuscules, I et L lus 1, O lu 0, tirets ignorés, 10 à 24 signes reçus) ou l'ancien
// jeton de parrainage (32 signes base64url, casse gardée).
const SHARE_CODE_RE = /^[0-9A-HJKMNP-TV-Z]{10}$/;
const LEGACY_REFERRAL_RE = /^[A-Za-z0-9_-]{32}$/;
const MAP_KINDS = new Set(['marker', 'totem', 'live_check']);
const MARKER_TYPES = new Set(['place', 'glow', 'totem', 'ride', 'live_check']);
const STATUSES = new Set(['upcoming', 'live', 'ended']);
// Contrat v2 (RPC_PUBLIC_LINK_PREVIEW.md, CH04 item 55) : gabarits de `share_links.template`, mesures et fenêtres de la
// fenêtre honnête (`honest_count_at`). Plus d'URL d'avatar ni de graine d'avatar (la base ne rend plus `avatar_key`, relecture 30) : la clé opaque de l'image cuite viendra avec la fabrique (CH14 item 32).
const TEMPLATES = new Set(['place', 'glow', 'listing', 'memory', 'profile', 'question', 'deal', 'tier', 'piste', 'duo',
  'city', 'world', 'postcard']);
const FACT_METRICS = new Set(['going', 'checkin']);
const FACT_WINDOWS = new Set(['hour', 'tonight', 'today', 'week', 'month', 'days']);
const IMAGE_VERSION_RE = /^[0-9a-f]{16}$/;

const decodeSeg = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const handleFrom = (raw, { requireAt }) => {
  let v = decodeSeg(String(raw || '').trim());
  if (v.startsWith('@')) v = v.slice(1);
  else if (requireAt) return null;
  return HANDLE_RE.test(v) ? v : null;
};

/**
 * Lit le chemin comme l'app le fait (`constants/shareSignal.ts` › parseSharePathname,
 * `app/+native-intent.tsx`). Renvoie null si le chemin n'est pas dans le périmètre.
 *  - { scope: 'at', key, appPath }       /@Neon
 *  - { scope: 'profile', key, appPath }  /profile/{uuid} | /profile/@Neon | /profile/Neon
 *  - { scope: 'marker', key, appPath }   /map/{marker|totem|live_check}/{uuid}
 *  - { scope: 'share', key, appPath, ref } /share/{code} (CH04 item 54, lu comme `share_code_normalize`) : l'app s'ouvre
 *    à la racine avec `ref={code}` (le bandeau « X t'invite » et le parrainage) ; ouvrir l'objet lui-même attend la
 *    route `/share/<code>` de l'app (CH06 item 59)
 *  - { scope: 'generic', appPath }       /share, /map, /profile, ou un id illisible
 */
export function parsePath(pathname) {
  const parts = String(pathname || '/').split('/').filter(Boolean);
  const head = parts[0] ? decodeSeg(parts[0]) : '';

  if (head.startsWith('@')) {
    const handle = handleFrom(head, { requireAt: true });
    if (handle && parts.length === 1) // %40 et non @ : dans un lien maptrotter:// ou intent://, « @ » serait lu comme séparateur d'identifiants.
      return { scope: 'at', key: handle, appPath: `%40${handle}` };
    return { scope: 'generic', appPath: '' };
  }
  if (head === 'share') {
    const code = parts.length === 2 ? shareCodeOnly(decodeSeg(parts[1])) : null;
    return code ? { scope: 'share', key: code, appPath: '', ref: code } : { scope: 'generic', appPath: '' };
  }
  if (head === 'profile') {
    const raw = parts[1] ? decodeSeg(parts[1]) : '';
    if (parts.length === 2 && UUID_RE.test(raw)) {
      return { scope: 'profile', key: raw.toLowerCase(), appPath: `profile/${raw.toLowerCase()}` };
    }
    const handle = parts.length === 2 ? handleFrom(raw, { requireAt: false }) : null;
    if (handle) return { scope: 'profile', key: handle, appPath: `profile/%40${handle}` };
    return { scope: 'generic', appPath: '' };
  }
  if (head === 'map') {
    const kind = parts[1] || '';
    const id = parts[2] ? decodeSeg(parts[2]) : '';
    if (parts.length === 3 && MAP_KINDS.has(kind) && UUID_RE.test(id)) {
      return { scope: 'marker', key: id.toLowerCase(), appPath: `map/${kind}/${id.toLowerCase()}` };
    }
    return { scope: 'generic', appPath: '' };
  }
  return null;
}

/**
 * Le `ref` d'un lien, sous la forme que l'app accepte (`hooks/utils/referralToken.ts`) : le code de partage ramené à sa
 * forme canonique (10 signes, majuscules), ou l'ancien jeton de 32 signes tel quel. Sinon null (un UUID n'est pas un
 * parrainage).
 */
export function shareRefFrom(raw) {
  const v = String(raw ?? '').trim();
  if (LEGACY_REFERRAL_RE.test(v)) return v;
  return shareCodeOnly(v);
}

/** Le code de partage seul (10 signes canoniques), jamais l'ancien jeton : c'est la clé de `/share/<code>`. */
function shareCodeOnly(raw) {
  const v = String(raw ?? '').trim();
  if (v.length < 10 || v.length > 24) return null;
  const code = v.toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/-/g, '');
  return SHARE_CODE_RE.test(code) ? code : null;
}

/**
 * Paramètres repris vers l'app : ref (code de partage ou ancien jeton de parrainage), invite et meetup (jetons). Rien
 * d'autre.
 */
export function passthroughQuery(searchParams) {
  const out = new URLSearchParams();
  const ref = shareRefFrom(searchParams.get('ref'));
  if (ref) out.set('ref', ref);
  for (const name of ['invite', 'meetup']) {
    const v = searchParams.get(name);
    if (v && TOKEN_RE.test(v)) out.set(name, v);
  }
  const qs = out.toString();
  return qs ? `?${qs}` : '';
}

export function pickLang(request, searchParams) {
  const forced = (searchParams.get('lang') || '').toLowerCase();
  if (forced === 'fr' || forced === 'en') return forced;
  const header = (request.headers.get('accept-language') || '').toLowerCase();
  for (const part of header.split(',')) {
    const tag = part.trim().slice(0, 2);
    if (tag === 'fr') return 'fr';
    if (tag === 'en') return 'en';
  }
  return 'en';
}

export function pickPlatform(request) {
  const ua = request.headers.get('user-agent') || '';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  return 'desktop';
}

// ---------------------------------------------------------------------------
// Liste blanche : tout ce qui n'est pas ici est jeté (voir RPC_PUBLIC_LINK_PREVIEW.md).

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const countAtLeast3 = (v) => (Number.isInteger(v) && v >= 3 && v < 1_000_000 ? v : null);
const iso = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const tz = (v) => {
  if (typeof v !== 'string' || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2}$/.test(v)) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: v });
    return v;
  } catch {
    return null;
  }
};
const template = (v) => (TEMPLATES.has(v) ? v : null);
const status = (v) => (STATUSES.has(v) ? v : null);

/** Celui qui partage : nommé (pseudo seul) ou « Quelqu'un » (`named: false`, Discret) ; null hors code. */
const inviter = (v) => {
  if (!v || typeof v !== 'object') return null;
  if (v.named === true) {
    const username = handleFrom(v.username, { requireAt: false });
    return username ? { named: true, username } : { named: false };
  }
  return v.named === false ? { named: false } : null;
};

/** Un fait daté de la fenêtre honnête : mesure connue, au lieu, 3 au moins, avec sa fenêtre ; sinon rien. */
const fact = (v) => {
  if (!v || typeof v !== 'object' || !FACT_METRICS.has(v.metric) || v.zone !== 'place') return null;
  const n = countAtLeast3(v.n);
  const w = v.window && typeof v.window === 'object' ? v.window : null;
  if (!n || !w || !FACT_WINDOWS.has(w.key)) return null;
  const days = Number.isInteger(w.days) && w.days > 0 && w.days <= 90 ? w.days : null;
  if (w.key === 'days' && !days) return null;
  return { metric: v.metric, n, zone: 'place', window: { key: w.key, days, since: iso(w.since), until: iso(w.until), tz: tz(w.tz) } };
};

/** La suite d'après la fin : des glows publics, sans position ni compte, 3 au plus. */
const nextGlow = (v) => {
  if (!v || typeof v !== 'object') return null;
  const title = str(v.title, 90);
  if (!title) return null;
  return {
    title,
    marker_type: 'glow',
    starts_at: iso(v.starts_at),
    ends_at: iso(v.ends_at),
    status: status(v.status),
    door: handleFrom(v.door, { requireAt: false }),
  };
};
const list = (v, pick, max) => (Array.isArray(v) ? v.map(pick).filter(Boolean).slice(0, max) : []);

export function sanitizePreview(raw) {
  if (!raw || typeof raw !== 'object' || raw.available !== true) return { available: false };
  const common = {
    available: true,
    version: Number.isInteger(raw.version) ? raw.version : null,
    inviter: inviter(raw.inviter),
    image_version: typeof raw.image_version === 'string' && IMAGE_VERSION_RE.test(raw.image_version) ? raw.image_version : null,
  };
  if (raw.kind === 'profile') {
    const handle = handleFrom(raw.handle, { requireAt: false });
    if (!handle) return { available: false };
    return {
      ...common,
      kind: 'profile',
      template: 'profile',
      handle,
      // Relecture du 9 déc. (moyen) : count_glows et count_cities n'ont ni fenêtre ni portée, et « un chiffre sans sa
      // fenêtre » est interdit partout : le Worker ne les écrit plus (G283), même si le serveur les envoie encore.
    };
  }
  if (raw.kind === 'marker') {
    const markerType = MARKER_TYPES.has(raw.marker_type) ? raw.marker_type : 'place';
    const title = str(raw.title, 90);
    if (!title) return { available: false };
    return {
      ...common,
      kind: 'marker',
      template: template(raw.template),
      marker_type: markerType,
      title,
      door: handleFrom(raw.door, { requireAt: false }),
      city: str(raw.city, 60),
      country: typeof raw.country === 'string' && /^[A-Z]{2}$/.test(raw.country) ? raw.country : null,
      tz: tz(raw.tz),
      starts_at: iso(raw.starts_at),
      ends_at: iso(raw.ends_at),
      status: status(raw.status),
      facts: list(raw.facts, fact, 3),
      next_here: list(raw.next_here, nextGlow, 3),
    };
  }
  return { available: false };
}

// ---------------------------------------------------------------------------
// Textes (fr, en). Voix : docs/brand/IDENTITE.md § 7.

const T = {
  fr: {
    locale: 'fr_FR',
    open: "Ouvrir dans l'app",
    openHint: "Tu as déjà Maptrotter ? Le lien s'ouvre directement dedans.",
    desktopHint: 'Ouvre ce lien sur ton téléphone pour le voir dans Maptrotter.',
    playLive: 'Disponible sur Google Play',
    playSoon: 'Bientôt sur Google Play',
    iosLive: "Télécharger dans l'App Store",
    iosSoon: "Bientôt sur l'App Store",
    tagline: 'La carte qui s’allume là où les voyageurs se retrouvent.',
    genericTitle: "Quelqu'un t'a envoyé un signal",
    genericDesc: 'Ouvre-le dans Maptrotter : jobs, trajets, spots et soirées, sur une carte vivante.',
    fadedTitle: "Ce signal s'est éteint",
    fadedDesc: "Le lieu ou le glow n'est plus en ligne. La ville, elle, est toujours allumée.",
    profileTitle: (h) => `@${h} sur Maptrotter`,
    profileDesc: 'Retrouve ce trotter sur la carte et allume ta ville avec lui.',
    types: { place: 'Spot', glow: 'Glow', totem: 'Totem', ride: 'Trajet', live_check: 'Question live' },
    inCity: (c) => `à ${c}`,
    live: 'En ce moment',
    ended: 'Terminé',
    until: (d) => `jusqu'au ${d}`,
    // Un fait daté se lit comme dans l'app (`honestCount.line` : mesure, fenêtre, zone ; fr.json) ; jamais sans fenêtre.
    measure: { going: (n) => `${n} « j'y vais »`, checkin: (n) => `${n} passages` },
    window: {
      hour: (from, to) => (from && to ? `entre ${from} et ${to}` : 'dans la dernière heure pleine'),
      tonight: (from, to) => (to ? `ce soir jusqu'à ${to}` : 'ce soir'),
      today: (from, to) => (to ? `aujourd'hui jusqu'à ${to}` : "aujourd'hui"),
      week: () => 'ces 7 derniers jours',
      month: (from, to, d) => `ces ${d || 30} derniers jours`,
      days: (from, to, d) => `ces ${d} derniers jours`,
    },
    here: 'ici',
    footer: 'Maptrotter',
    report: 'Signaler',
    reportHref: 'mailto:contact@maptrotter.xyz?subject=Signalement',
    privacy: 'Confidentialité',
    terms: 'Conditions',
    privacyHref: '/fr/privacy',
    termsHref: '/fr/terms',
    legal: 'Mentions légales',
    legalHref: '/legals',
  },
  en: {
    locale: 'en_AU',
    open: 'Open in the app',
    openHint: 'Already have Maptrotter? The link opens straight in it.',
    desktopHint: 'Open this link on your phone to see it in Maptrotter.',
    playLive: 'Get it on Google Play',
    playSoon: 'Coming soon to Google Play',
    iosLive: 'Download on the App Store',
    iosSoon: 'Coming soon to the App Store',
    tagline: 'The map that lights up where travellers meet.',
    genericTitle: 'Someone sent you a signal',
    genericDesc: 'Open it in Maptrotter: jobs, rides, spots and nights out, on a living map.',
    fadedTitle: 'This signal has faded',
    fadedDesc: "The place or glow isn't live any more. The city still is.",
    profileTitle: (h) => `@${h} on Maptrotter`,
    profileDesc: 'Find this trotter on the map and light up your city together.',
    types: { place: 'Spot', glow: 'Glow', totem: 'Totem', ride: 'Ride', live_check: 'Live question' },
    inCity: (c) => `in ${c}`,
    live: 'Happening now',
    ended: 'Ended',
    until: (d) => `until ${d}`,
    measure: { going: (n) => `${n} "I'm going"`, checkin: (n) => `${n} visits` },
    window: {
      hour: (from, to) => (from && to ? `between ${from} and ${to}` : 'in the last full hour'),
      tonight: (from, to) => (to ? `tonight until ${to}` : 'tonight'),
      today: (from, to) => (to ? `today until ${to}` : 'today'),
      week: () => 'in the last 7 days',
      month: (from, to, d) => `in the last ${d || 30} days`,
      days: (from, to, d) => `in the last ${d} days`,
    },
    here: 'here',
    footer: 'Maptrotter',
    report: 'Report',
    reportHref: 'mailto:contact@maptrotter.xyz?subject=Report',
    privacy: 'Privacy',
    terms: 'Terms',
    privacyHref: '/privacy',
    termsHref: '/terms',
    legal: 'Legal',
    legalHref: '/legals',
  },
};

const fmtWhen = (isoValue, zone, lang) => {
  if (!isoValue || !zone) return null; // Sans fuseau fiable, pas d'heure : une heure fausse est pire qu'aucune.
  return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-AU', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(isoValue));
};

const fmtClock = (isoValue, zone, lang) => {
  if (!isoValue || !zone) return null;
  return new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-AU', { timeZone: zone, hour: '2-digit', minute: '2-digit' })
    .format(new Date(isoValue));
};

/** « 3 « j'y vais » entre 10:00 et 11:00 ici » : la mesure, sa fenêtre et sa zone, jamais un nombre seul. */
const factLine = (f, lang) => {
  const t = T[lang];
  const measure = t.measure[f.metric];
  const win = t.window[f.window.key];
  if (!measure || !win) return null;
  const from = fmtClock(f.window.since, f.window.tz, lang);
  const to = fmtClock(f.window.until, f.window.tz, lang);
  return `${measure(f.n)} ${win(from, to, f.window.days)} ${t.here}`;
};

/** Titre, description et image Open Graph, à partir d'un aperçu déjà filtré. */
export function describe(target, preview, lang) {
  const t = T[lang];
  if (target.scope === 'generic' || preview == null) {
    return { ogKind: 'default', title: t.genericTitle, desc: t.genericDesc, avatar: null };
  }
  if (!preview.available) {
    return { ogKind: 'default', title: t.fadedTitle, desc: t.fadedDesc, avatar: null };
  }
  if (preview.kind === 'profile') {
    return {
      ogKind: 'profile',
      showsContent: true,
      title: t.profileTitle(preview.handle),
      desc: t.profileDesc,
      // v2 : plus aucune photo ; l'avatar cuit attend la fabrique d'images (CH12 item 23, CH14 item 32).
      avatar: null,
    };
  }
  const typeLabel = t.types[preview.marker_type] || t.types.place;
  const bits = [preview.city ? `${typeLabel} ${t.inCity(preview.city)}` : typeLabel];
  if (preview.status === 'live') bits.push(t.live);
  else if (preview.status === 'ended') bits.push(t.ended);
  else {
    const when = fmtWhen(preview.starts_at, preview.tz, lang);
    if (when) bits.push(when);
  }
  if (preview.marker_type === 'totem' && preview.status !== 'ended') {
    const until = fmtWhen(preview.ends_at, preview.tz, lang);
    if (until) bits.push(t.until(until));
  }
  if (preview.status !== 'ended') {
    const first = (preview.facts || []).map((f) => factLine(f, lang)).find(Boolean);
    if (first) bits.push(first);
  }
  const ogKind = preview.marker_type === 'glow' || preview.marker_type === 'live_check' ? 'glow' : 'place';
  return { ogKind, title: preview.title, desc: bits.join(' · '), avatar: null, showsContent: true };
}

// ---------------------------------------------------------------------------
// HTML

export const esc = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function storeLinks(env, kindForUtm) {
  const playLive = env.PLAY_STORE_LIVE === '1';
  const base = (env.PLAY_STORE_URL || DEFAULT_PLAY_URL).trim();
  const referrer = encodeURIComponent(`utm_source=share&utm_medium=link&utm_content=${kindForUtm}`);
  const play = playLive ? `${base}${base.includes('?') ? '&' : '?'}referrer=${referrer}` : null;
  const ios = (env.APP_STORE_URL || '').trim();
  return { play, ios: /^https:\/\/apps\.apple\.com\//.test(ios) ? ios : null };
}

export function appLinks(appPath, qs, platform, playUrl) {
  const path = `${appPath}${qs}`;
  if (platform === 'android') {
    const fallback = playUrl ? `;S.browser_fallback_url=${encodeURIComponent(playUrl)}` : '';
    return `intent://${path}#Intent;scheme=${APP_SCHEME};package=${ANDROID_PACKAGE}${fallback};end`;
  }
  return `${APP_SCHEME}://${path}`;
}

export function renderPage({ origin, pathname, lang, platform, info, openHref, stores, ogImages = false, legalPages = false }) {
  const t = T[lang];
  // Tant que les pages `/privacy` et `/terms` ne sont pas publiées (LEGAL_PAGES !== "1"), un seul lien vers la page
  // légale que la landing porte déjà (`/legals`). Un lien de pied de page ne mène jamais à une page absente.
  const legalLinks = legalPages
    ? `<a href="${t.privacyHref}">${esc(t.privacy)}</a> · <a href="${t.termsHref}">${esc(t.terms)}</a>`
    : `<a href="${t.legalHref}">${esc(t.legal)}</a>`;
  // W5 : « Signaler » sur toute page qui montre du contenu d'utilisateur (titre, question, pseudo).
  const reportLink = info.showsContent ? ` · <a href="${t.reportHref}" rel="nofollow">${esc(t.report)}</a>` : '';
  const canonical = `${origin}${pathname}`; // Jamais la query : elle peut porter un jeton.
  // Tant que les images `/og/*.png` (1200x630) ne sont pas publiées (OG_IMAGES !== "1"), on sert le visuel que la landing
  // porte déjà : `/splash.png` (871x261). Une adresse d'image absente ferait un aperçu cassé.
  const ogImage = ogImages ? `${origin}/og/${info.ogKind}-${lang}.png` : `${origin}/splash.png`;
  const ogSize = ogImages ? [1200, 630] : [871, 261];
  const showOpen = platform !== 'desktop';
  const playBtn = stores.play
    ? `<a class="store" href="${esc(stores.play)}" rel="noopener">${esc(t.playLive)}</a>`
    : `<span class="store soon">${esc(t.playSoon)}</span>`;
  const iosBtn = stores.ios
    ? `<a class="store" href="${esc(stores.ios)}" rel="noopener">${esc(t.iosLive)}</a>`
    : `<span class="store soon">${esc(t.iosSoon)}</span>`;
  const storeRow = platform === 'ios' ? iosBtn + playBtn : playBtn + iosBtn;
  const avatar = info.avatar
    ? `<img class="avatar" src="${esc(info.avatar)}" alt="" width="96" height="96" referrerpolicy="no-referrer">`
    : '';

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(info.title)} · Maptrotter</title>
<meta name="description" content="${esc(info.desc)}">
<meta name="robots" content="noindex, follow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#1A222D">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Maptrotter">
<meta property="og:locale" content="${t.locale}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:title" content="${esc(info.title)}">
<meta property="og:description" content="${esc(info.desc)}">
<meta property="og:image" content="${esc(ogImage)}">
<meta property="og:image:width" content="${ogSize[0]}">
<meta property="og:image:height" content="${ogSize[1]}">
<meta property="og:image:alt" content="Maptrotter">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(info.title)}">
<meta name="twitter:description" content="${esc(info.desc)}">
<meta name="twitter:image" content="${esc(ogImage)}">
<link rel="icon" href="/favicon.png">
<style>
:root{--fond:#1A222D;--abysse:#0F172A;--surface:#232C3B;--trait:rgba(255,255,255,.08);--corail:#E2725B;--or:#E5B869;--amour:#FF2D95;--signal:#00E5FF;--texte:#F4F7FB;--doux:#A7B1C2;color-scheme:dark}
*{box-sizing:border-box}
html,body{margin:0;background:var(--abysse);color:var(--texte);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{min-height:100svh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:max(24px,env(safe-area-inset-top)) 20px max(24px,env(safe-area-inset-bottom))}
.card{width:100%;max-width:440px;background:var(--fond);border:1px solid var(--trait);border-radius:24px;padding:28px 24px;text-align:center}
.mark{font-weight:900;letter-spacing:.08em;font-size:15px;color:var(--corail);margin:0 0 6px}
.filets{display:flex;gap:6px;justify-content:center;margin:0 auto 22px}
.filets i{display:block;width:56px;height:3px;border-radius:2px}
.filets i:first-child{background:var(--amour)}.filets i:last-child{background:var(--signal)}
.avatar{width:96px;height:96px;border-radius:50%;object-fit:cover;border:2px solid var(--trait);margin:0 auto 14px;display:block}
h1{font-size:24px;line-height:1.25;margin:0 0 10px;overflow-wrap:anywhere}
.desc{color:var(--doux);margin:0 0 24px}
.open{display:block;background:var(--corail);color:var(--fond);font-weight:800;text-decoration:none;padding:15px 18px;border-radius:16px;box-shadow:0 0 18px rgba(226,114,91,.45)}
.open:focus-visible,.store:focus-visible{outline:3px solid var(--signal);outline-offset:3px}
.hint{color:var(--doux);font-size:13px;margin:10px 0 22px}
.stores{display:flex;flex-direction:column;gap:10px}
.store{display:block;border:1px solid rgba(255,255,255,.18);border-radius:14px;padding:12px 14px;color:var(--texte);text-decoration:none;font-weight:700;font-size:15px}
.store.soon{color:var(--doux);border-style:dashed;font-weight:600}
.tagline{color:var(--or);font-size:14px;margin:26px 0 0}
footer{margin-top:22px;font-size:12px;color:var(--doux)}
footer a{color:var(--doux)}
</style>
</head>
<body>
<main>
<div class="card">
<p class="mark">MAPTROTTER</p>
<div class="filets" aria-hidden="true"><i></i><i></i></div>
${avatar}
<h1>${esc(info.title)}</h1>
<p class="desc">${esc(info.desc)}</p>
${showOpen ? `<a class="open" href="${esc(openHref)}">${esc(t.open)}</a>\n<p class="hint">${esc(t.openHint)}</p>` : `<p class="hint">${esc(t.desktopHint)}</p>`}
<div class="stores">${storeRow}</div>
<p class="tagline">${esc(t.tagline)}</p>
</div>
<footer>${esc(t.footer)}${reportLink} · ${legalLinks}</footer>
</main>
</body>
</html>`;
}

export const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy':
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'permissions-policy': 'geolocation=(), camera=(), microphone=()',
};

// ---------------------------------------------------------------------------
// RPC anonyme dédiée : public_link_preview(p_scope, p_key), v2 (CH04 item 55, migration 20261209180000 ; contrat
// RPC_PUBLIC_LINK_PREVIEW.md). Sans empreinte de `x-mt-worker-key` posée pour cette RPC, chaque appel compte au plafond
// par adresse, celle du Worker (30 par minute, 600 par jour) : l'empreinte se pose au déploiement
// (api_guard.set_worker_key('public_link_preview', …)), avec PREVIEW_RPC=1.

export async function fetchPreview(env, target, { cache, waitUntil, fetchImpl = fetch } = {}) {
  if (target.scope === 'generic') return null;
  if (env.PREVIEW_RPC !== '1' || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;
  const cacheKey = new Request(`https://preview-cache.invalid/${target.scope}/${target.key.toLowerCase()}`);
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return sanitizePreview(await hit.json());
  }
  let raw;
  try {
    const res = await fetchImpl(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/public_link_preview`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
        'content-type': 'application/json',
        accept: 'application/json',
        // La clé du Worker (la même que pour note_guest_view) : sans empreinte posée pour cette RPC, elle ne change rien.
        ...(env.GUEST_VIEW_WORKER_KEY ? { 'x-mt-worker-key': env.GUEST_VIEW_WORKER_KEY } : {}),
      },
      body: JSON.stringify({ p_scope: target.scope, p_key: target.key }),
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null; // Panne ou RPC absente : page générique, jamais d'erreur visible.
    raw = await res.json();
  } catch {
    return null;
  }
  const clean = sanitizePreview(raw);
  if (cache && waitUntil) {
    const stored = new Response(JSON.stringify(clean), {
      headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=120' },
    });
    waitUntil(cache.put(cacheKey, stored));
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Plafond de débit du Worker (relecture du 9 déc., porte du déploiement ; C7 « aucune énumération possible »).
// Le plafond de la base ne voit que l'adresse du Worker : celui-ci compte donc lui-même, par visiteur, sur les chemins de
// repli seulement. La clé est un HMAC de l'adresse normalisée (le même hachage que l'appareil du jour, `deviceId`) : jamais
// l'adresse en clair, rien n'est rangé en dehors de la mémoire de l'instance (un compteur par fenêtre d'une minute, purgé
// à chaque fenêtre), rien n'est journalisé (PARTAGE_VIE_PRIVEE § 10). Si la liaison Workers Rate Limiting
// (`env.RATE_LIMITER`, wrangler.jsonc › ratelimits) est posée, elle compte aussi, par la même clé hachée.
export const RATE_LIMIT_PER_MINUTE = 60;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_KEYS = 5000;
const rateState = { windowStart: 0, counts: new Map() };
// Sel d'instance si aucun secret n'est posé : la clé ne se recalcule pas hors de l'instance, et ne survit pas à elle.
// Tiré à la première demande, pas à l'import : Workers refuse tout aléa en portée globale (erreur 10021 au déploiement).
let instanceSaltValue = null;
const instanceSalt = () => (instanceSaltValue ??= crypto.getRandomValues(new Uint8Array(16)).join(''));

export function resetRateLimit() {
  rateState.windowStart = 0;
  rateState.counts.clear();
}

export async function overLimit(request, env, { limiter, now = new Date(), scope = '', max = RATE_LIMIT_PER_MINUTE } = {}) {
  const address = normalizeAddress(request.headers.get('cf-connecting-ip'));
  if (!address) return false; // Sans adresse, rien à compter (en dev, sous Node).
  const hashed = await deviceId(env.GUEST_VIEW_DEVICE_SECRET || instanceSalt(), address, now);
  if (!hashed) return false;
  // `scope` : une route à part (la liste d'attente) compte à part, avec son propre plafond `max`.
  const key = scope ? scope + ':' + hashed : hashed;
  const t = now.getTime();
  const windowStart = t - (t % RATE_WINDOW_MS);
  if (rateState.windowStart !== windowStart || rateState.counts.size > RATE_MAX_KEYS) {
    rateState.windowStart = windowStart;
    rateState.counts.clear();
  }
  const count = (rateState.counts.get(key) || 0) + 1;
  rateState.counts.set(key, count);
  if (count > max) return true;
  // `limiter` : la liaison de la route ; null = aucune liaison (jamais celle des liens partagés).
  const binding = limiter === undefined ? env.RATE_LIMITER : limiter;
  if (binding && typeof binding.limit === 'function') {
    try {
      const { success } = await binding.limit({ key });
      if (!success) return true;
    } catch {
      /* La liaison en panne ne ferme pas la page : le compteur de l'instance a déjà compté. */
    }
  }
  return false;
}

export function tooMany() {
  return new Response('Too Many Requests', {
    status: 429,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '60', 'x-robots-tag': 'noindex' },
  });
}

export async function handleShare(request, env, { cache, waitUntil, fetchImpl, now, limiter } = {}) {
  const url = new URL(request.url);
  const target = parsePath(url.pathname);
  if (!target) return null;
  if (await overLimit(request, env, { limiter, now })) return tooMany();
  const lang = pickLang(request, url.searchParams);
  const platform = pickPlatform(request);
  // CH12 item 24, CH14 item 45 : hors du chemin de la page.
  const countedHere = noteVisit(request, env, target, { waitUntil, fetchImpl, now });
  const preview = await fetchPreview(env, target, { cache, waitUntil, fetchImpl });
  const info = describe(target, preview, lang);
  const stores = storeLinks(env, target.scope);
  // Relecture du 8 déc., ligne 4 : la page vient de compter la vue de ce visiteur ; `via=page` dit à l'app ouverte
  // depuis le bouton de ne pas la recompter ce jour-là (app/[page]/[type]/[id].tsx). Il ne peut que retirer une vue.
  // `/share/<code>` : le code du chemin part vers l'app comme `ref` (il gagne sur un `ref` de la query).
  // Relecture du 9 déc. (C1, étude 12 § 3.10) : `/share/<code>` n'envoie à l'app que son code (`ref`), jamais un `invite`,
  // un `meetup` ni un autre `ref` de la query : sinon n'importe qui collerait son jeton au code d'une personne de confiance.
  const params = target.scope === 'share' ? new URLSearchParams() : new URLSearchParams(url.searchParams);
  if (target.ref) params.set('ref', target.ref);
  let qs = passthroughQuery(params);
  if (countedHere) qs = `${qs}${qs ? '&' : '?'}via=page`;
  const openHref = appLinks(target.appPath, qs, platform, stores.play);
  const html = renderPage({ origin: url.origin, pathname: url.pathname, lang, platform, info, openHref, stores, ogImages: env.OG_IMAGES === '1', legalPages: env.LEGAL_PAGES === '1' });
  const headers = new Headers(PAGE_HEADERS);
  headers.set('content-language', lang);
  headers.set('vary', 'accept-language, user-agent');
  return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
}

// ---------------------------------------------------------------------------
// .well-known : servi par le Worker, pour ne dépendre ni de l'envoi des dossiers
// cachés par Wrangler ni du type MIME d'un fichier sans extension.

export function wellKnownResponse(text, method) {
  if (typeof text !== 'string' || text.includes('REMPLACER_')) {
    // Empreintes non fournies : on ne publie pas un fichier faux.
    return new Response('assetlinks: fingerprints not configured\n', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '3600' },
    });
  }
  JSON.parse(text); // Un JSON cassé fait échouer le déploiement au premier appel, pas en silence.
  return new Response(method === 'HEAD' ? null : text, {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
      'access-control-allow-origin': '*',
    },
  });
}
