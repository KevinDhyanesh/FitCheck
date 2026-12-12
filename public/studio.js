// Fitcheck studio: the step flow, the page's motion and the 3D fitting model.
// Presentation only. Everything that reads charts, keeps measurements or scores sizes stays in app.js and fit.mjs;
// this file only watches the elements app.js already updates.
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------------- Steps ---------------- */
const tabs = $$('.step-tab');
const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
const blob = $('.steps-blob');
let current = 0;

function placeBlob(index, animate) {
  const tab = tabs[index], bar = tab.parentElement.getBoundingClientRect(), box = tab.getBoundingClientRect();
  const to = { left: box.left - bar.left, width: box.width };
  const from = { left: parseFloat(blob.style.left) || to.left, width: parseFloat(blob.style.width) || to.width };
  blob.style.left = `${to.left}px`; blob.style.width = `${to.width}px`;
  if (!animate || reducedMotion.matches || from.left === to.left) return;
  // Liquid hand-off: the drop first stretches over both tabs, then lets go of the old one.
  const left = Math.min(from.left, to.left), right = Math.max(from.left + from.width, to.left + to.width);
  blob.animate([
    { left: `${from.left}px`, width: `${from.width}px` },
    { left: `${to.left > from.left ? from.left : left}px`, width: `${right - left}px`, offset: .45 },
    { left: `${to.left}px`, width: `${to.width}px` }
  ], { duration: 620, easing: 'cubic-bezier(.65,0,.35,1)' });
}

function go(step, { focusPanel = false } = {}) {
  const index = Math.max(0, Math.min(tabs.length - 1, step - 1));
  if (index !== current) {
    tabs.forEach((tab, i) => { const on = i === index; tab.setAttribute('aria-selected', on); tab.tabIndex = on ? 0 : -1; panels[i].hidden = !on; });
    panels[index].classList.remove('entering'); void panels[index].offsetWidth; panels[index].classList.add('entering');
    placeBlob(index, true); current = index;
    stage?.setStep(index + 1);
  }
  if (focusPanel) {
    const top = $('.steps').getBoundingClientRect().top + scrollY - 90;
    if (Math.abs(scrollY - top) > 40) scrollTo({ top, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  }
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => go(i + 1));
  tab.addEventListener('keydown', e => {
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault(); const target = (next + tabs.length) % tabs.length; go(target + 1); tabs[target].focus();
  });
});
document.addEventListener('click', e => { const to = e.target.closest('[data-go]'); if (to) go(+to.dataset.go, { focusPanel: true }); });
addEventListener('resize', () => placeBlob(current, false));
document.fonts?.ready.then(() => placeBlob(current, false));
placeBlob(0, false);

// app.js checks the measurements when Find my fit is pressed; make sure the form it points at is on screen first.
$('#calculate').addEventListener('click', () => {
  const category = $('[data-category].active')?.dataset.category || 'tops';
  const needed = $(`#${category === 'tops' ? 'chest' : 'waist'}`);
  if (!$('#profile-form').checkValidity() || !needed.value) go(1, { focusPanel: true });
}, true);

// When app.js shows a result, pour it into step three.
const results = $('#results');
let shown = false;
new MutationObserver(() => {
  const now = !results.hidden;
  $('#drop-empty').hidden = now;
  tabs[2].classList.toggle('ready', now);
  if (now && !shown) {
    go(3, { focusPanel: true });
    results.focus({ preventScroll: true });
    stage?.celebrate();
  }
  if (now) countUp();
  shown = now;
}).observe(results, { attributes: true, attributeFilter: ['hidden'], childList: true });

function countUp() {
  const el = results.querySelector('.count'); if (!el || reducedMotion.matches) return;
  const to = +el.dataset.to, start = performance.now();
  const tick = now => { const t = Math.min(1, (now - start) / 1300); el.textContent = Math.round(to * (1 - Math.pow(1 - t, 4))); if (t < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

/* ---------------- Page motion ---------------- */
const topbar = $('.topbar');
const onScroll = () => topbar.classList.toggle('scrolled', scrollY > innerHeight * .55);
addEventListener('scroll', onScroll, { passive: true }); onScroll();
new IntersectionObserver(([entry]) => $('.hero').classList.toggle('offscreen', !entry.isIntersecting)).observe($('.hero'));
const revealer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('in'); revealer.unobserve(entry.target); } }), { threshold: .15 });
$$('.lab-head, .how h2, .how-list li').forEach((el, i) => { el.classList.add('reveal'); el.style.transitionDelay = `${(i % 3) * 90}ms`; revealer.observe(el); });

/* ---------------- Measurement guides ---------------- */
const guides = {
  height: 'Height: stand straight against a wall, heels down.',
  chest: 'Chest: around the fullest part, tape level under the arms.',
  waist: 'Waist: around your natural waist, just above the navel.',
  hip: 'Hips: around the widest part of your seat.',
  shoulder: 'Shoulders: across your back, from shoulder point to shoulder point.',
  length: 'Top length: from the high shoulder down, on a top you like.',
  inseam: 'Inseam: from the crotch seam to the hem, on trousers you like.'
};
const idle = 'Drag to turn. Pick a field to see where to measure.';
$('#profile-form').addEventListener('focusin', e => { if (!guides[e.target.id]) return; $('#stage-caption').textContent = guides[e.target.id]; stage?.focusField(e.target.id); });
$('#profile-form').addEventListener('focusout', () => { $('#stage-caption').textContent = idle; stage?.focusField(null); });
const category = () => $('[data-category].active')?.dataset.category || 'tops';
$('#categories').addEventListener('click', () => setTimeout(() => { $('#stage-model').textContent = category() === 'tops' ? 'Tee' : 'Trousers'; stage?.setModel(category()); }));
$('#stage-model').textContent = category() === 'tops' ? 'Tee' : 'Trousers';

/* ---------------- 3D ---------------- */
let stage = null;
const turn = d => stage?.turn(d);
$('#turn-left').addEventListener('click', () => turn(-.5));
$('#turn-right').addEventListener('click', () => turn(.5));
$('#turn-reset').addEventListener('click', () => stage?.reset());
$('#stage3d').addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { turn(-.3); e.preventDefault(); } if (e.key === 'ArrowRight') { turn(.3); e.preventDefault(); } });

const later = window.requestIdleCallback || (fn => setTimeout(fn, 200));
later(async () => {
  const probe = document.createElement('canvas');
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) return; // The SVG stand-ins stay.
  let THREE;
  try { THREE = await import('/vendor/three/three.module.js'); } catch { return; }
  const { makeStudio } = await import('/studio-3d.js').catch(() => ({}));
  if (!makeStudio) return;
  stage = makeStudio(THREE, { hero: $('#hero3d'), stage: $('#stage3d'), model: category(), reducedMotion });
  stage.setStep(current + 1);
});
