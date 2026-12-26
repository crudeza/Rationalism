/* ?fps=1: frame rate, worst frame of the last second and draw calls, top right. Measurement only. */
(function () {
  if (!/[?&]fps=1\b/.test(location.search)) return;
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;right:8px;top:6px;font:12px monospace;color:#8f8;background:#000a;padding:3px 6px;z-index:8;pointer-events:none';
  addEventListener('DOMContentLoaded', () => document.body.appendChild(el));
  let last = performance.now(), from = last, n = 0, worst = 0;
  (function tick(now) {
    n++; worst = Math.max(worst, now - last); last = now;
    if (now - from >= 1000) { el.textContent = Math.round(n * 1000 / (now - from)) + ' fps · peor ' + Math.round(worst) + ' ms'; from = now; n = 0; worst = 0; }
    requestAnimationFrame(tick);
  })(last);
})();
