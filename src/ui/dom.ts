type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | ((e: any) => void) | undefined | null>;

/** Tiny hyperscript: h('div.class#id', { onclick }, children). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | string, attrs: Attrs = {}, ...children: Child[]): HTMLElement {
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(tag);
  const el = document.createElement(m?.[1] || 'div');
  for (const part of (m?.[2] ?? '').match(/[.#][\w-]+/g) ?? []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export function svgIcon(path: string, size = 14) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('width', String(size));
  s.setAttribute('height', String(size));
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.5');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = path;
  return s;
}

export const ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m19.5 19.5-4.2-4.2"/>',
  sound: '<path d="M4 9.5v5h4l5 4v-13l-5 4H4z"/><path d="M16 9.5a3.8 3.8 0 0 1 0 5M18.5 7a7.2 7.2 0 0 1 0 10"/>',
  mute: '<path d="M4 9.5v5h4l5 4v-13l-5 4H4z"/><path d="m16.5 9.5 5 5M21.5 9.5l-5 5"/>',
  tour: '<path d="M7.5 5.5v13l11-6.5z"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1"/>',
  sources: '<path d="M4 6.5h16M4 12h16M4 17.5h11"/>',
  layers: '<path d="m12 3.5 8.5 4.7-8.5 4.7-8.5-4.7L12 3.5z"/><path d="m3.5 12.6 8.5 4.7 8.5-4.7"/><path d="m3.5 16.4 8.5 4.7 8.5-4.7"/>',
  back: '<path d="m14.5 17.5-5.5-5.5 5.5-5.5"/>',
  sky: '<path d="M3 19.5h18"/><path d="M7.5 19.5a4.5 4.5 0 0 1 9 0"/><path d="M12 3.5v3M6 7l1.8 1.8M18 7l-1.8 1.8M3.5 12.5h2.5M18 12.5h2.5"/>',
  pin: '<path d="M12 21s-6-5.5-6-10.8a6 6 0 1 1 12 0C18 15.5 12 21 12 21z"/><circle cx="12" cy="10.2" r="2"/>',
  close: '<path d="M17.5 6.5 6.5 17.5M6.5 6.5l11 11"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  hide: '<path d="M3 3l18 18M10.5 10.5a2.1 2.1 0 0 0 3 3M9.5 5.3A9.5 9.5 0 0 1 12 5c5 0 9 4.5 10 7-.5 1.1-1.3 2.4-2.5 3.6M6.1 6.1C4 7.6 2.6 9.7 2 12c1 2.5 5 7 10 7 1.6 0 3-.4 4.3-1"/>',
  broadcast: '<circle cx="12" cy="12" r="1.8"/><path d="M8.2 15.8a5.4 5.4 0 0 1 0-7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.2 18.8a9.6 9.6 0 0 1 0-13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"/>',
  camera: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2.5l1.3-2h4.4l1.3 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.2"/>',
  prev: '<path d="m14.5 17.5-5.5-5.5 5.5-5.5"/>',
  next: '<path d="m9.5 17.5 5.5-5.5-5.5-5.5"/>',
  play: '<path d="M7.5 5.5v13l11-6.5z"/>',
  pause: '<rect x="6.5" y="5.5" width="3.5" height="13" rx="0.5"/><rect x="14" y="5.5" width="3.5" height="13" rx="0.5"/>',
  orbit: '<circle cx="12" cy="12" r="2.8"/><ellipse cx="12" cy="12" rx="9.6" ry="3.9" transform="rotate(-24 12 12)"/>',
  solar: '<circle cx="12" cy="12" r="2.6"/><circle cx="12" cy="12" r="6.2"/><circle cx="12" cy="12" r="9.6" stroke-dasharray="2.2 2.2"/><circle cx="18.2" cy="12" r="1.4" fill="currentColor"/>',
  globe: '<circle cx="12" cy="12" r="8.8"/><path d="M3.2 12h17.6M12 3.2a13.5 13.5 0 0 1 0 17.6M12 3.2a13.5 13.5 0 0 0 0 17.6"/>',
  studio: '<path d="M2.5 7.5 12 3.5l9.5 4L12 11.5z"/><path d="M6 9.3v5.7c0 1.9 2.7 3.3 6 3.3s6-1.4 6-3.3V9.3"/>',
  book: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19.5v16.5H6.5a2 2 0 0 0-2 2V5.5z"/><path d="M4.5 18A2 2 0 0 1 6.5 16h13"/>',
  target: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  trophy: '<path d="M8.5 20.5h7M12 16.5v4M7.5 4.5h9v5a4.5 4.5 0 0 1-9 0v-5z"/><path d="M7.5 6.5h-3v2a3 3 0 0 0 3 3M16.5 6.5h3v2a3 3 0 0 1-3 3"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.8h-4.8"/>',
  hint: '<path d="M9.5 18h5M10.5 21h3M12 2.5a6.5 6.5 0 0 0-3.8 11.8c.6.5 1 1.2 1 2h5.6c0-.8.4-1.5 1-2A6.5 6.5 0 0 0 12 2.5z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l2.92-2.92a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-2.92 2.92a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
};

/** Set text only when it differs (rewriting identical text still invalidates style / layout). */
export function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

/** True when keyboard input belongs to a form field or editable surface. */
export function isTextInputTarget(target: EventTarget | null): boolean {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * True when focus sits on an interactive element whose native Space / Enter activation must not be stolen
 * by global shortcuts (buttons, links, tabs, listbox options, etc.).
 */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return false;
  if (el instanceof HTMLElement && isTextInputTarget(el)) return true;
  return (
    el.closest(
      'button, a[href], summary, [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="link"], [role="slider"], [role="checkbox"], [role="switch"], [role="radio"], [role="combobox"]',
    ) !== null
  );
}

/** Programmatically move focus into a newly opened panel, dialog, or card without scrolling the viewport. */
export function moveFocus(el: HTMLElement | null) {
  if (!el || !el.isConnected) return;
  if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}
