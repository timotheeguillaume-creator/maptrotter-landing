// Génère /soon (soon.html, anglais) et /fr/bientot (fr/bientot.html) : la page « Bientôt » et la liste d'attente.
// Usage : node scripts/build-soon.mjs      (aucune dépendance ; à relancer après tout changement du gabarit, des textes ou de la FAQ)
// Même en-tête, même fond, mêmes polices et même bouton que l'accueil : leurs styles et le script des polices sont lus dans
// home/template.html (zones /*[base]*/, /*[top]*/, /*[foot]*/, /*[cta]*/), pour qu'il n'y ait qu'une seule source.
// Le formulaire vient de scripts/lib/liste.mjs, le même que celui de la feuille de l'accueil.
// La FAQ visible et son JSON-LD viennent du même fichier (home/faq-soon-<langue>.json).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { listeForm, FORM_CSS } from './lib/liste.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://maptrotter.xyz';
const template = readFileSync(join(ROOT, 'home', 'template.html'), 'utf8');
const zone = (name) => {
  const m = template.match(new RegExp(`/\\*\\[${name}\\]\\*/\\n([\\s\\S]*?)/\\*\\[/${name}\\]\\*/`));
  if (!m) throw new Error('zone absente du gabarit : ' + name);
  return m[1];
};
const fonts = template.match(/<script>\n\/\/ Montserrat[\s\S]*?<\/script>/)?.[0];
if (!fonts) throw new Error('script des polices introuvable dans le gabarit');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const faq = (l) => JSON.parse(readFileSync(join(ROOT, 'home', `faq-soon-${l}.json`), 'utf8'));

const PAGES = {
  fr: {
    file: 'fr/bientot.html', path: '/fr/bientot', other: 'en', otherPath: '/soon', otherUp: 'EN', otherName: 'English version',
    home: '/', homeLabel: 'Maptrotter, accueil', locale: 'fr_FR', og: `${SITE}/og/home-fr.png`,
    title: 'Bientôt · Maptrotter, la carte des voyageurs',
    description: 'Maptrotter n’est pas encore sortie. Laisse ton adresse : on t’écrit une seule fois, le jour où ça s’allume. Premier terrain : Perth et l’Australie-Occidentale.',
    navLabel: 'Site', guides: 'Guides',
    h1: 'Bientôt,<br>ta ville s’allume.',
    lead: 'L’app n’est pas encore sur Google Play ni sur l’App Store. Laisse ton adresse : on t’écrit une seule fois, le jour où ça s’allume.',
    ready: 'Prêt : l’app tourne en test sur Android. Pas prêt : les stores, la date de sortie, la version iPhone. On n’annonce pas de date tant qu’elle n’est pas sûre. Premier terrain : Perth et l’Australie-Occidentale, pour les gens de 18 ans et plus.',
    faqTitle: 'Questions fréquentes',
    footLabel: 'Pied de page', legal: 'Mentions légales', open: 'Données ouvertes', openHref: '/donnees-ouvertes',
    orgDescription: 'Maptrotter est une application de carte sociale pour voyageurs, en préparation. Premier terrain : l’Australie-Occidentale.',
  },
  en: {
    file: 'soon.html', path: '/soon', other: 'fr', otherPath: '/fr/bientot', otherUp: 'FR', otherName: 'Version française',
    home: '/en/', homeLabel: 'Maptrotter, home', locale: 'en_AU', og: `${SITE}/og/home-en.png`,
    title: 'Coming soon · Maptrotter, the map for travellers',
    description: 'Maptrotter has not launched yet. Leave your address: we write to you once, the day it lights up. First ground: Perth and Western Australia.',
    navLabel: 'Site', guides: 'Guides',
    h1: 'Soon,<br>your city lights up.',
    lead: 'The app is not on Google Play or the App Store yet. Leave your address: we’ll write to you once, the day it lights up.',
    ready: 'Ready: the app runs in testing on Android. Not ready: the stores, a launch date, the iPhone version. We won’t announce a date until it’s certain. First ground: Perth and Western Australia, for people aged 18 and over.',
    faqTitle: 'Frequently asked questions',
    footLabel: 'Footer', legal: 'Legal notice', open: 'Open data', openHref: '/open-data',
    orgDescription: 'Maptrotter is a social map app for travellers, in preparation. First ground: Western Australia.',
  },
};

const CSS = `${zone('base')}${zone('top')}${zone('foot')}${zone('cta')}${FORM_CSS}
html{scroll-padding-top:16px}
main{flex:1;width:100%;max-width:640px;margin:0 auto;padding:22px 22px 32px}
h1{font:900 clamp(34px,9.4vw,54px)/.98 var(--titre);text-transform:uppercase;letter-spacing:.005em;text-shadow:0 6px 0 rgba(0,0,0,.28)}
.lead{max-width:30em;margin-top:14px;font:500 17px/1.5 var(--titre);color:var(--parchemin)}
.lsw{margin-top:26px;padding:20px;border-radius:20px;background:var(--eau);box-shadow:-6px 0 24px rgba(0,229,255,.14),6px 0 24px rgba(255,45,149,.16)}
.ready{margin-top:26px;font:400 15px/1.55 var(--sys);color:var(--doux)}
h2{margin-top:34px;font:800 19px/1.25 var(--titre)}
dt{margin-top:18px;font:700 16px/1.35 var(--sys)}
dd{margin-top:4px;font:400 15px/1.55 var(--sys);color:var(--doux)}
@media (min-width:900px){
  .top{padding:26px 48px 0}
  .brand img{width:250px}
  .nav .guides{display:inline-flex}
  main{padding-top:48px}
  .foot{display:flex;justify-content:space-between;align-items:center;min-height:74px;padding:8px 48px 22px;text-align:left}
  .links{margin:0}
}
@media (prefers-reduced-motion:reduce){*,::before,::after{animation:none!important;transition:none!important}.cta-turn{display:none!important}}`;

function head(P) {
  const here = SITE + P.path;
  const other = PAGES[P.other];
  const org = {
    '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Maptrotter', alternateName: 'MapTrotter', url: `${SITE}/`,
    logo: { '@type': 'ImageObject', url: `${SITE}/assets/img/logo-512.png`, width: 512, height: 512 },
    email: 'contact@maptrotter.xyz', description: P.orgDescription,
  };
  const site = { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'Maptrotter', inLanguage: ['fr', 'en'], publisher: { '@id': `${SITE}/#organization` } };
  const fr = P.path === '/fr/bientot';
  return [
    `<title>${esc(P.title)}</title>`,
    `<meta name="description" content="${esc(P.description)}">`,
    '<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">',
    `<link rel="canonical" href="${here}">`,
    `<link rel="alternate" hreflang="fr" href="${SITE}/fr/bientot">`,
    `<link rel="alternate" hreflang="en" href="${SITE}/soon">`,
    `<link rel="alternate" hreflang="x-default" href="${SITE}/soon">`,
    '<link rel="icon" type="image/png" href="/favicon.png">',
    '<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Maptrotter">',
    `<meta property="og:locale" content="${P.locale}">`,
    `<meta property="og:locale:alternate" content="${other.locale}">`,
    `<meta property="og:url" content="${here}">`,
    `<meta property="og:title" content="${esc(P.title)}">`,
    `<meta property="og:description" content="${esc(P.description)}">`,
    `<meta property="og:image" content="${P.og}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(P.title)}">`,
    `<meta name="twitter:description" content="${esc(P.description)}">`,
    `<meta name="twitter:image" content="${P.og}">`,
    '<script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@graph': [org, site] }) + '</script>',
    '<script type="application/ld+json">' + JSON.stringify(faq(fr ? 'fr' : 'en')) + '</script>',
  ].join('\n');
}

for (const [code, P] of Object.entries(PAGES)) {
  const items = faq(code).mainEntity.map((q) => `<dt>${esc(q.name)}</dt><dd>${esc(q.acceptedAnswer.text)}</dd>`).join('\n');
  const html = `<!doctype html>
<html lang="${code}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#1a222d">
${head(P)}
<!-- Page générée par scripts/build-soon.mjs. Polices, en-tête, pied et bouton : ceux de l'accueil (home/template.html). -->
${fonts}
<style>
${CSS}
</style>
<script src="/assets/js/liste.js" defer></script>
</head>
<body>
<header class="top">
  <a class="brand" href="${P.home}" aria-label="${P.homeLabel}"><img src="/assets/img/logo-live.webp" width="560" height="168" alt="Maptrotter live"></a>
  <nav class="nav" aria-label="${P.navLabel}"><a class="guides" href="/blog">${P.guides}</a><a class="lang" href="${P.otherPath}" hreflang="${P.other}" lang="${P.other}" aria-label="${P.otherName}">${P.otherUp}</a></nav>
</header>
<main>
  <h1>${P.h1}</h1>
  <p class="lead">${esc(P.lead)}</p>
  ${listeForm(code, { fancy: true })}
  <p class="ready">${esc(P.ready)}</p>
  <h2>${P.faqTitle}</h2>
  <dl>
${items}
  </dl>
</main>
<footer class="foot">
  <p class="sig">Maptrotter <b>live</b>, Maptrotter <b>love</b>.</p>
  <nav class="links" aria-label="${P.footLabel}"><a href="/blog">${P.guides}</a><a href="/legals">${P.legal}</a><a href="${P.openHref}">${P.open}</a><span>© 2026 Maptrotter</span></nav>
</footer>
</body>
</html>
`;
  const out = join(ROOT, P.file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(P.file, html.length, 'octets');
}
