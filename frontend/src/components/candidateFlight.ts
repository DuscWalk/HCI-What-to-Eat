// The original + can be replaced by a stepper before the server acknowledges an addition.
// Keep its coordinates, not the element. Resolve the landing point after the badge has laid out.
export function candidateFlight(button: HTMLButtonElement) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !document.body.animate) return;
  const { left, top, width, height } = button.getBoundingClientRect();
  const x = left + width / 2, y = top + height / 2;
  const scope = button.closest('.b-page, .candidate-panel, .recommend-drawer, .shop-detail-page, .discovery-home');
  if (!scope) return;
  return () => requestAnimationFrame(() => {
    if (!scope.isConnected || !scope.getClientRects().length) return;
    const bag = scope.querySelector('.header-selection svg, .menu-cart svg, .recommend-bag svg, .group-tab[aria-pressed="true"] svg');
    if (!bag) return;
    let target = bag;
    let box = target.getBoundingClientRect();
    if (box.bottom <= 0 || box.right < 0 || box.left >= innerWidth) {
      const tab = document.querySelector('.bottom-nav button[aria-current="page"] svg');
      if (!tab || !scope.matches('.b-page')) return;
      target = tab;
      box = target.getBoundingClientRect();
    }
    if (!box.width || !box.height || box.top >= innerHeight) return;
    const dx = box.left + box.width / 2 - x, dy = box.top + box.height / 2 - y;
    const distance = Math.hypot(dx, dy);
    // Bend sideways for a bag directly above the button; don't let the apex go off screen.
    const bend = Math.min(85, distance * .22) * (x + dx / 2 > innerWidth / 2 ? -1 : 1);
    const lift = Math.min(110, distance * .24, (y + dy / 2) * .5);
    const ball = document.createElement('span');
    ball.className = 'candidate-flight';
    ball.setAttribute('aria-hidden', 'true');
    document.body.append(ball);
    const frames = Array.from({ length: 25 }, (_, i) => {
      const t = i / 24, arch = 4 * t * (1 - t);
      const px = x + dx * t + bend * arch;
      const py = y + dy * t - lift * arch;
      return { transform: `translate3d(${px}px,${py}px,0) scale(${1 - .55 * t * t})` };
    });
    const flight = ball.animate(frames, { duration: Math.min(560, 330 + .35 * distance), easing: 'cubic-bezier(.24,.44,.55,1)' });
    flight.oncancel = () => ball.remove();
    flight.onfinish = () => {
      ball.remove();
      if (target.isConnected) target.animate([
        { transform: 'scale(1)' }, { transform: 'translateY(2px) scale(1.22,.89)' },
        { transform: 'translateY(-2px) scale(.94,1.12)' }, { transform: 'scale(1)' },
      ], { duration: 300, easing: 'ease-out' });
    };
  });
}
