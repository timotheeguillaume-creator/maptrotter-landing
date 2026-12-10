// La liste d'attente : ouvre la feuille de l'accueil et envoie le formulaire sans quitter la page.
// Sans ce fichier, le bouton est un lien vers /fr/bientot (ou /soon) et le formulaire se poste tel quel : rien n'est perdu.
(function () {
  var d = document, f = d.querySelector('.ls');
  if (!f) return;
  var w = f.parentNode, dlg = d.querySelector('dialog'), open = d.querySelector('[data-open]');
  function say(id) {
    [].forEach.call(w.querySelectorAll('.ms p'), function (p) { p.classList.toggle('on', p.id === id); });
    return d.getElementById(id);
  }
  function wrong(id, field) {
    say(id);
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', id);
    field.focus();
  }

  if (dlg && dlg.showModal && open) {
    open.addEventListener('click', function (e) {
      e.preventDefault();
      dlg.showModal();
      f.email.focus();
    });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.querySelector('.x').addEventListener('click', function () { dlg.close(); });
  }

  // Le bouton « Retirer mon adresse » : même formulaire, sans la case à cocher.
  var gone = f.querySelector('.retire'), leaving = false;
  if (gone) gone.addEventListener('click', function () { leaving = true; });

  f.noValidate = true;
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var remove = leaving || (e.submitter && e.submitter.value === 'remove');
    leaving = false;
    f.email.removeAttribute('aria-invalid');
    f.consent.removeAttribute('aria-invalid');
    if (!f.email.checkValidity()) return wrong('erreur-email', f.email);
    if (!remove && !f.consent.checked) return wrong('erreur-case', f.consent);
    var go = remove ? gone : f.querySelector('.cta, .envoi');
    go.setAttribute('aria-busy', 'true');
    var data = new FormData(f);
    if (remove) data.set('action', 'remove');
    fetch(f.action, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams(data) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.ok && j.removed) {
          say('retiree').focus();
        } else if (j.ok) {
          d.documentElement.classList.add('waited');
          say('merci').focus();
        } else if (j.error === 'email') wrong('erreur-email', f.email);
        else if (j.error === 'consent') wrong('erreur-case', f.consent);
        else say('plus-tard').focus();
      })
      .catch(function () { say('plus-tard').focus(); })
      .then(function () { go.removeAttribute('aria-busy'); });
  });
})();
