/**
 * Live prefers-reduced-motion media query helper.
 * Tracks OS / browser changes dynamically so camera flights, idle drift, cutaway transitions,
 * and decorative shader pulses all respect the user's preference immediately.
 */
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function prefersReducedMotion(): boolean {
  return mq ? mq.matches : false;
}

export function onReducedMotionChange(fn: (reduced: boolean) => void): () => void {
  if (!mq) return () => {};
  const handler = (e: MediaQueryListEvent) => fn(e.matches);
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}
