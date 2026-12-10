// La ville qui vit : après la vague d'ouverture (jouée par le CSS seul), quatre scènes, deux tours, puis la ville reste allumée.
// L'horloge est l'animation de la ligne sous la ville : aucun minuteur, donc tout se fige quand elle se fige.
(function () {
  var root = document.documentElement;
  var scene = document.querySelector('.scene');
  var city = scene.querySelector('.city');
  var hold = scene.querySelector('.hold');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !scene.getAnimations || !window.IntersectionObserver) return;

  var tour = ['friends', 'job', 'tonight', 'world'];
  var order = ['wave', 'calm'].concat(tour, tour, 'rest');
  var now = -1;

  function play(i) {
    now = i;
    scene.dataset.act = order[i];
    if (order[i] === 'rest') return;
    scene.querySelector('.line-' + order[i]).getAnimations()[0].finished
      .then(function () { if (now === i) play(i + 1); }, function () {});
  }
  // Au survol ou à l'appui sur la ville, ou au retour à l'écran : la scène repart si elle s'était arrêtée.
  function replay() {
    if (order[now] === 'rest' && !root.classList.contains('still')) play(1);
  }
  // Onglet caché, ou pause demandée par la personne : tout se fige, bordure du bouton comprise.
  function freeze() {
    root.classList.toggle('still', document.hidden || hold.getAttribute('aria-pressed') === 'true');
    replay();
  }

  // Hors de l'écran : figé. Le premier coup d'œil, juste après la première image, lance l'horloge.
  var eye = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      entry.target.classList.toggle('away', !entry.isIntersecting);
      if (entry.target !== scene) return;
      if (now < 0) play(0);
      else if (entry.isIntersecting) replay();
    });
  });
  eye.observe(scene);
  eye.observe(document.querySelector('.cta'));

  document.addEventListener('visibilitychange', freeze);
  city.addEventListener('pointerenter', replay);   // la ville seulement : un appui sur la pause ne relance rien
  city.addEventListener('pointerdown', replay);
  hold.addEventListener('click', function () {
    hold.setAttribute('aria-pressed', hold.getAttribute('aria-pressed') !== 'true');
    freeze();
  });
  hold.hidden = false;
  if (document.hidden) freeze();
})();
