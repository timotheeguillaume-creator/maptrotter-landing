// La liste d'attente : le gabarit du formulaire (un seul, pour l'accueil et pour les pages /soon et /fr/bientot),
// ses textes en français et en anglais, ses styles, et la feuille (<dialog>) de l'accueil.
// Utilisé par scripts/build-home.mjs et scripts/build-soon.mjs. Le comportement est dans assets/js/liste.js.
// Aucun chiffre, aucun compteur d'inscrits : rien de ce qui est affiché ici ne dit combien de personnes sont inscrites.

export const TX = {
  fr: {
    soon: '/fr/bientot',
    title: 'Un seul message, à la sortie.',
    label: 'Ton adresse e-mail',
    consent: 'J’ai 18 ans ou plus, et je veux bien recevoir un message à la sortie.',
    submit: 'Préviens-moi',
    privacy: 'Comment on garde ton adresse',
    close: 'Fermer',
    ok: 'C’est noté. On t’écrit une seule fois, le jour où ça s’allume.',
    email: 'Cette adresse ne ressemble pas à une adresse e-mail. Vérifie-la, puis réessaie.',
    box: 'Coche la case pour qu’on puisse t’écrire à la sortie.',
    later: 'Ça ne marche pas pour l’instant. Réessaie plus tard.',
  },
  en: {
    soon: '/soon',
    title: 'One message, at launch.',
    label: 'Your email address',
    consent: 'I’m 18 or over, and I’m happy to get one message at launch.',
    submit: 'Tell me',
    privacy: 'How we keep your address',
    close: 'Close',
    ok: 'Got it. We’ll write to you once, the day it lights up.',
    email: 'That doesn’t look like an email address. Check it and try again.',
    box: 'Tick the box so we can write to you at launch.',
    later: 'It isn’t working right now. Please try again later.',
  },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// Le bouton principal. `fancy` : le bouton aux deux filets qui tournent (la page /soon) ; sinon un bouton corail plein
// (la feuille de l'accueil : la bordure qui tourne reste à un seul endroit à l'écran, celui de l'accueil).
const button = (label, fancy) => (fancy
  ? `<button class="cta" type="submit"><span class="cta-halo"></span><span class="cta-ring"><span class="cta-wide"><span class="cta-turn"></span></span><span class="cta-join"></span></span><span class="cta-label">${label}</span></button>`
  : `<button class="envoi" type="submit">${label}</button>`);

// Le formulaire et ses quatre messages. Sans JavaScript : la page se recharge avec une ancre (#merci, #erreur-email,
// #erreur-case, #plus-tard) et le message correspondant s'affiche (:target). Avec JavaScript : le même message, au même endroit.
export function listeForm(lang, { fancy = false } = {}) {
  const t = TX[lang];
  return `<div class="lsw"><div class="ms">
<p id="merci" role="status" tabindex="-1"><i class="sp"></i>${esc(t.ok)}</p>
<p id="erreur-email" class="er" role="alert" tabindex="-1">${esc(t.email)}</p>
<p id="erreur-case" class="er" role="alert" tabindex="-1">${esc(t.box)}</p>
<p id="plus-tard" class="er" role="alert" tabindex="-1">${esc(t.later)}</p>
</div>
<form class="ls" method="post" action="/api/waitlist">
<input type="hidden" name="lang" value="${lang}">
<p class="hp" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></p>
<label for="ls-e">${t.label}</label>
<input id="ls-e" name="email" type="email" required maxlength="254" autocomplete="email" inputmode="email">
<label class="ck"><input type="checkbox" name="consent" value="1" required><span>${esc(t.consent)}</span></label>
${button(t.submit, fancy)}
<p class="pv"><a href="/legals#liste-attente">${t.privacy}</a></p>
</form></div>`;
}

// La feuille de l'accueil : un <dialog> natif (piège de focus, Échap, fond), le même formulaire dedans.
export function listeDialog(lang) {
  const t = TX[lang];
  return `<dialog aria-labelledby="ls-t"><div class="dl"><button class="x" type="button" aria-label="${t.close}"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button><h2 id="ls-t">${t.title}</h2>${listeForm(lang)}</div></dialog>`;
}

// Styles du formulaire (communs aux deux endroits ; les variables viennent de la page). Les noms `go` et `wait` sont déjà
// pris par les deux icônes du bouton pause de l'accueil (home/template.html) : ne pas les reprendre ici.
export const FORM_CSS = `.ls{display:grid;gap:12px}
.ls label{font:600 15px/1.3 var(--sys)}
.ls input[type=email]{width:100%;min-height:50px;padding:0 14px;border-radius:12px;border:1px solid rgba(255,255,255,.4);background:#0f161f;color:var(--texte);font:16px var(--sys)}
.ls .ck{display:flex;gap:12px;align-items:center;min-height:44px;font-weight:400;color:var(--doux)}
.ck input{flex:none;width:24px;height:24px;accent-color:var(--cyan)}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.envoi{min-height:52px;border:0;border-radius:15px;background:var(--corail);color:var(--encre);font:700 16px var(--sys);cursor:pointer}
button.cta{justify-self:start;border:0;background:none;cursor:pointer}
.pv{font:400 13px/1.4 var(--sys)}.pv a{display:inline-block;padding:8px 0;color:var(--doux)}
.ms p{display:none;margin-bottom:12px;font:500 16px/1.45 var(--sys);color:var(--texte)}
.ms .er{color:#ffb4a8}
.ms p:target,.ms p.on{display:block}
.ms p:focus{outline:0}
.lsw:has(#merci:target) .ls,.lsw:has(#merci.on) .ls{display:none}
.sp{display:inline-block;width:12px;height:12px;margin-right:10px;border-radius:50%;background:radial-gradient(closest-side,#fff 0 24%,var(--cyan) 36%,transparent);box-shadow:0 0 14px 4px rgba(0,229,255,.5);animation:kindle 1.6s var(--expo) both}
@keyframes kindle{from{opacity:0;transform:scale(.2)}60%{opacity:1;transform:scale(1.25)}to{opacity:1;transform:none}}`;

// Styles de la feuille et de la lumière qui s'allume dans la ville (accueil seulement).
export const SHEET_CSS = `dialog{margin:auto;width:min(92vw,420px);padding:0;border:0;border-radius:20px;background:var(--eau);color:var(--texte);box-shadow:-6px 0 24px rgba(0,229,255,.16),6px 0 24px rgba(255,45,149,.18)}
dialog[open]{animation:sheet .24s var(--expo)}
dialog::backdrop{background:rgba(8,12,18,.55)}
@keyframes sheet{from{opacity:0;transform:translateY(14px)}}
.dl{position:relative;padding:22px 20px 14px}
.dl h2{margin-bottom:14px;padding-right:44px;font:800 20px/1.2 var(--titre)}
.x{position:absolute;top:6px;right:6px;display:grid;place-items:center;width:44px;height:44px;border:0;border-radius:12px;background:none;color:var(--doux);cursor:pointer}
.lueur{--s:calc(var(--k)*15);background:radial-gradient(closest-side,#fff 0 8%,var(--cyan) 14%,rgba(0,229,255,.32) 34%,transparent);opacity:0}
.waited .lueur{animation:kindle 1.6s var(--expo) both}
@media (max-width:639px){dialog{margin:auto 0 0;width:100%;max-width:none;border-radius:20px 20px 0 0}}`;

// Les trois morceaux que build-home.mjs pose dans le gabarit quand le bouton est allumé.
export function homePieces(lang, live) {
  if (!live) return { LISTE_CSS: '', LISTE_SCRIPT: '', LISTE_LIGHT: '', LISTE_DIALOG: '', CTA_ATTR: '' };
  return {
    LISTE_CSS: FORM_CSS + '\n' + SHEET_CSS,
    LISTE_SCRIPT: '<script src="/assets/js/liste.js" defer></script>',
    LISTE_LIGHT: '<i class="at lueur dot" style="--x:-1;--y:3"></i>',
    LISTE_DIALOG: listeDialog(lang),
    CTA_ATTR: ' data-open aria-haspopup="dialog"',
  };
}
