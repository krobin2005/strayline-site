/* Home cover: the Strayline film's opening scene (normal traffic as a flowing surface, strays lifting off).
   Drag to orbit, tap the surface to launch a stray. Pauses when off screen or in a background tab. */
(function () {
  'use strict';
  const canvas = document.getElementById('stage');
  if (!canvas || !window.SL || !window.SL.Film) return;
  const film = new window.SL.Film(canvas);
  film.p = 0;
  let raf = 0, last = 0, visible = true;
  function tick(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    film.frame(Math.min(0.05, (now - last) / 1000 || 0.016)); last = now;
    raf = requestAnimationFrame(tick);
  }
  const kick = () => { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; kick(); }).observe(canvas);
  document.addEventListener('visibilitychange', kick);
  window.addEventListener('resize', () => film.resize());
  film.frame(0.016);  // first frame at once, so the cover is never blank
  kick();
})();
