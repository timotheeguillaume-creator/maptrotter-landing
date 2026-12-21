// Génère les deux accueils (index.html en français, en/index.html en anglais) d'après home/template.html.
// Usage : node scripts/build-home.mjs      (aucune dépendance ; à relancer après tout changement du gabarit ou des textes)
// Le dessin, les styles et les polices sont dans le gabarit ; ici : les textes des deux langues, l'en-tête, les liens.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { homePieces } from './lib/liste.mjs';
import { readSite } from './lib/editeur.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://maptrotter.xyz';

// ---- LE réglage : le bouton de l'accueil -------------------------------------------------------------------------
// Il vient de home/site.json ("liste"), le seul interrupteur de la liste d'attente (`node scripts/liste.mjs on|off|etat`).
// false : « Lire nos guides » (mène au blog, qui existe). true : « Préviens-moi au lancement » (mène à la page Bientôt
// et à la liste d'attente : CH12 item 11). `node scripts/build-home.mjs --liste` construit la page avec le bouton allumé
// (essais, captures, mesures) sans toucher à l'interrupteur : à ne pas commiter.
const WAITLIST_LIVE = readSite(ROOT).liste || process.argv.includes('--liste');

const LANGS = {
  fr: {
    path: '/', other: 'en', otherUp: 'EN', locale: 'fr_FR', ogImage: `${SITE}/og/home-fr.png`,
    title: 'Maptrotter, la carte des voyageurs : jobs, trajets, spots et soirées',
    description: 'Maptrotter, la carte de là où tu es, avec les gens d’ici : tes potes, un job à deux rues, un plan pour ce soir. Pour les voyageurs en Australie. Bientôt sur Android.',
    ogTitle: 'Maptrotter · Allume ta ville.',
    ogDescription: 'La carte de là où tu es, avec les gens d’ici : tes potes, un job, un plan pour ce soir.',
    ogAlt: 'Maptrotter : une ville dessinée, la nuit, qui s’allume',
    home: 'Maptrotter, accueil', navLabel: 'Site', guides: 'Guides', otherLabel: 'English version',
    promises: [
      ['Personne ne<br>trotte seul.', 'Tu viens d’arriver&nbsp;? Retrouve des voyageurs, un&nbsp;job à deux rues, un plan pour ce&nbsp;soir.'],
      ['Allume<br>ta ville.', 'La carte de là où tu es, avec les gens d’ici&nbsp;: tes potes, un&nbsp;job, un plan pour ce&nbsp;soir.'],
      ['Reste près<br>des tiens.', 'Tes potes, ta famille&nbsp;: vois où ils sont, quand ils choisissent de se montrer.'],
    ],
    cta: WAITLIST_LIVE ? 'Préviens-moi au lancement' : 'Lire nos guides',
    ctaHref: WAITLIST_LIVE ? '/fr/bientot' : '/blog',
    caption: 'Une ville dessinée, la nuit, qui s’allume. Deux amis se rejoignent sur une place. Un job proposé trouve quelqu’un à deux rues. Le soir, des gens arrivent de partout pour un concert. Un appui sur le monde du surf, et la côte s’éclaire.',
    l1: 'Tes potes sont là.', l2: 'Un job à deux rues.', l3: 'Ce soir, ça s’allume ici.', l4: 'Ton monde s’allume.',
    pause: 'Mettre l’animation en pause', footLabel: 'Pied de page', legal: 'Mentions légales', open: 'Données ouvertes',
    openHref: '/donnees-ouvertes',
    orgDescription: 'Maptrotter est une application de carte sociale pour voyageurs, en préparation. Premier terrain : l’Australie-Occidentale.',
  },
  en: {
    path: '/en/', other: 'fr', otherUp: 'FR', locale: 'en_AU', ogImage: `${SITE}/og/home-en.png`,
    title: 'Maptrotter, the map for travellers: jobs, mates, spots and nights out',
    description: 'Maptrotter is the map of where you are, with the people who are here: your mates, a job two streets away, something on tonight. Made for travellers in Australia. Coming soon to Android.',
    ogTitle: 'Maptrotter · Light up your city.',
    ogDescription: 'The map of where you are, with the people who are here: your mates, a job, something on tonight.',
    ogAlt: 'Maptrotter: a drawn city at night, lighting up',
    home: 'Maptrotter, home', navLabel: 'Site', guides: 'Guides', otherLabel: 'Version française',
    promises: [
      ['Nobody trots<br>alone.', 'Just landed? Find fellow travellers, a&nbsp;job two streets away, something on&nbsp;tonight.'],
      ['Light up<br>your city.', 'The map of where you are, with the people who are&nbsp;here: your mates, a&nbsp;job, something on&nbsp;tonight.'],
      ['Keep your<br>people close.', 'Your mates, your family: see where they are, when they choose to show&nbsp;up.'],
    ],
    cta: WAITLIST_LIVE ? 'Tell me when it launches' : 'Read our guides',
    ctaHref: WAITLIST_LIVE ? '/soon' : '/blog',
    caption: 'A drawn city at night, lighting up. Two friends meet in a square. A job on offer finds someone two streets away. In the evening, people arrive from everywhere for a gig. One tap on the surf world, and the coast lights up.',
    l1: 'Your mates are here.', l2: 'A job two streets away.', l3: 'Tonight, it lights up right here.', l4: 'Your world lights up.',
    pause: 'Pause the animation', footLabel: 'Footer', legal: 'Legal notice', open: 'Open data',
    openHref: '/open-data',
    orgDescription: 'Maptrotter is a social map app for travellers, in preparation. First ground: Western Australia.',
  },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function head(L) {
  const here = SITE + L.path;
  const other = LANGS[L.other];
  const jsonld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'Maptrotter', alternateName: 'MapTrotter', url: `${SITE}/`,
        logo: { '@type': 'ImageObject', url: `${SITE}/assets/img/logo-512.png`, width: 512, height: 512 },
        email: 'contact@maptrotter.xyz', description: L.orgDescription,
      },
      {
        '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'Maptrotter', inLanguage: ['fr', 'en'],
        publisher: { '@id': `${SITE}/#organization` },
      },
    ],
  };
  return [
    '<title>' + esc(L.title) + '</title>',
    `<meta name="description" content="${esc(L.description)}">`,
    '<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">',
    `<link rel="canonical" href="${here}">`,
    `<link rel="alternate" hreflang="fr" href="${SITE}/">`,
    `<link rel="alternate" hreflang="en" href="${SITE}/en/">`,
    `<link rel="alternate" hreflang="x-default" href="${SITE}/en/">`,
    '<link rel="alternate" type="application/rss+xml" title="Le Radar MapTrotter" href="/feed.xml">',
    '<link rel="icon" type="image/png" href="/favicon.png">',
    '<link rel="apple-touch-icon" href="/assets/img/apple-touch-icon.png">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Maptrotter">',
    `<meta property="og:locale" content="${L.locale}">`,
    `<meta property="og:locale:alternate" content="${other.locale}">`,
    `<meta property="og:url" content="${here}">`,
    `<meta property="og:title" content="${esc(L.ogTitle)}">`,
    `<meta property="og:description" content="${esc(L.ogDescription)}">`,
    `<meta property="og:image" content="${L.ogImage}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta property="og:image:alt" content="${esc(L.ogAlt)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(L.ogTitle)}">`,
    `<meta name="twitter:description" content="${esc(L.ogDescription)}">`,
    `<meta name="twitter:image" content="${L.ogImage}">`,
    '<script type="application/ld+json">' + JSON.stringify(jsonld) + '</script>',
  ].join('\n');
}

const template = readFileSync(join(ROOT, 'home', 'template.html'), 'utf8');
for (const [code, L] of Object.entries(LANGS)) {
  const other = LANGS[L.other];
  const vars = {
    LANG: code, HEAD: head(L), HOME: L.path, OTHER: other.path, OTHERLANG: L.other, OTHERUP: L.otherUp,
    CTA_HREF: L.ctaHref, CTA_LABEL: L.cta, OPEN: L.openHref,
    'T.home': L.home, 'T.navLabel': L.navLabel, 'T.guides': L.guides, 'T.otherLabel': L.otherLabel, 'T.h1': L.promises.map(([h]) => `<span class="ph">${h}</span>`).join(' '), 'T.sub': L.promises.map(([, s]) => `<p class="sub ph">${s}</p>`).join(''),
    'T.caption': L.caption, 'T.l1': L.l1, 'T.l2': L.l2, 'T.l3': L.l3, 'T.l4': L.l4, 'T.pause': L.pause,
    'T.footLabel': L.footLabel, 'T.legal': L.legal, 'T.open': L.open,
    ...homePieces(code, WAITLIST_LIVE),
  };
  const html = template.replace(/\/\*\[\/?[a-z]+\]\*\/\r?\n/g, '').replace(/^[ \t]*\{\{(LISTE_\w+)\}\}\n/gm, (m, k) => (vars[k] ? m : '')).replace(/\{\{([^}]+)\}\}/g, (_, k) => {
    if (!(k in vars)) throw new Error('variable inconnue : ' + k);
    return vars[k];
  });
  const out = code === 'fr' ? join(ROOT, 'index.html') : join(ROOT, 'en', 'index.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(out.replace(ROOT, '.'), html.length, 'octets');
}
