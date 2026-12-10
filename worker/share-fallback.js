// Maptrotter — Worker de maptrotter.xyz (entrée, `main` de wrangler.jsonc).
//
// Il ne tourne que sur les chemins listés dans `assets.run_worker_first` :
//   /.well-known/*, /apple-app-site-association, /share, /share/*, /map, /map/*,
//   /profile, /profile/*, /@*, /api/waitlist
// Tout le reste (accueil, blog, pages légales) est servi tel quel par les assets.
//
// Variables (wrangler.jsonc › vars, ou `wrangler secret put` pour la clé) :
//   PREVIEW_RPC        "1" pour appeler public_link_preview (seulement quand CH04 l'a livrée)
//   SUPABASE_URL       https://<ref>.supabase.co
//   SUPABASE_ANON_KEY  clé publique anon (secret Wrangler, jamais commitée)
//   PLAY_STORE_LIVE    "1" quand la fiche Play est publique
//   PLAY_STORE_URL     défaut : https://play.google.com/store/apps/details?id=com.xwalk.maptrotter
//   APP_STORE_URL      https://apps.apple.com/app/id<ID> ; vide = « Bientôt sur l'App Store »

import assetLinks from '../.well-known/assetlinks.json';
// Importé comme texte grâce à la règle `rules` de wrangler.jsonc (fichier sans extension).
import aasaText from '../.well-known/apple-app-site-association';
import { handleShare, wellKnownResponse } from './core.js';
import { handleWaitlist } from './waitlist.js';

const assetLinksText = JSON.stringify(assetLinks, null, 2);

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    // La liste d'attente (CH12 item 11) : la seule route qui reçoit un POST.
    if (pathname === '/api/waitlist') return handleWaitlist(request, env);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }

    if (pathname === '/.well-known/assetlinks.json') {
      return wellKnownResponse(assetLinksText, request.method);
    }
    if (pathname === '/.well-known/apple-app-site-association' || pathname === '/apple-app-site-association') {
      return wellKnownResponse(aasaText, request.method);
    }

    const page = await handleShare(request, env, {
      cache: typeof caches !== 'undefined' ? caches.default : undefined,
      waitUntil: (p) => ctx.waitUntil(p),
    });
    if (page) return page;

    // Autre fichier de /.well-known (ex. security.txt) : assets statiques.
    return env.ASSETS.fetch(request);
  },
};
