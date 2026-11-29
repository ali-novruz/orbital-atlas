/**
 * Author & portfolio: a quiet credit badge in the brand block (bottom-right sheet margin on desktop, under the
 * wordmark on phones) and the card it opens. The card is a native modal <dialog>: Escape and a click outside close
 * it, focus moves into it and back to the badge, and the app's keyboard shortcuts stay off while it is open.
 * Every external link opens in a new tab with rel="noopener noreferrer". AZ / EN follow the app language.
 */
import { h } from './dom';
import { getLang, onLangChange } from './i18n';

export const AUTHOR = {
  name: 'Ali Novruz',
  email: 'alinovruz29@gmail.com',
  site: 'https://www.alinovruz.app/',
  siteShort: 'alinovruz.app',
} as const;

interface Strings {
  badge: string;
  badgeAria: string;
  eyebrow: string;
  role: string;
  bio: string;
  projects: string;
  links: string;
  portfolio: string;
  contact: string;
  copy: string;
  copied: string;
  copyFailed: string;
  write: string;
  close: string;
  newTab: string;
  built: string;
  flowy: string;
  fintrack: string;
}

const STR: Record<'en' | 'az', Strings> = {
  en: {
    badge: 'Portfolio',
    badgeAria: 'Ali Novruz — author and portfolio',
    eyebrow: 'Author',
    role: 'Backend Engineer',
    bio: 'Software engineer building scalable system architectures, web applications (FlowyPixel), and financial solutions (FinTrack).',
    projects: 'Projects & services',
    links: 'Links & contact',
    portfolio: 'Portfolio',
    contact: 'Email',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Could not copy — select the address',
    write: 'Write',
    close: 'Close',
    newTab: 'opens in a new tab',
    built: 'Orbital Atlas is designed and built by Ali Novruz.',
    flowy: 'Website & Portfolio Builder Service',
    fintrack: 'Personal Finance & Expense Tracker',
  },
  az: {
    badge: 'Portfolio',
    badgeAria: 'Ali Novruz — müəllif və portfolio',
    eyebrow: 'Müəllif',
    role: 'Backend Engineer',
    bio: 'Ölçəklənə bilən sistem arxitekturaları, veb tətbiqləri (FlowyPixel) və maliyyə həlləri (FinTrack) hazırlayan proqram təminatı mühəndisi.',
    projects: 'Layihələr və xidmətlər',
    links: 'Bağlantılar və əlaqə',
    portfolio: 'Portfolio',
    contact: 'E-poçt',
    copy: 'Kopyala',
    copied: 'Kopyalandı',
    copyFailed: 'Kopyalanmadı — ünvanı seçin',
    write: 'Yaz',
    close: 'Bağla',
    newTab: 'yeni tabda açılır',
    built: 'Orbital Atlas Ali Novruz tərəfindən hazırlanıb.',
    flowy: 'Veb-sayt və Portfolio Qurucu Xidməti',
    fintrack: 'Şəxsi Maliyyə və Xərc İzləyicisi',
  },
};
const t = () => STR[getLang()];

const PROJECTS = [
  { name: 'FlowyPixel', url: 'https://flowypixel.com', host: 'flowypixel.com', desc: (s: Strings) => s.flowy },
  { name: 'FinTrack', url: 'https://fintrack.alinovruz.tech/', host: 'fintrack.alinovruz.tech', desc: (s: Strings) => s.fintrack },
] as const;

const LINKS = [
  { label: (s: Strings) => s.portfolio, url: 'https://www.alinovruz.app/', shown: 'alinovruz.app' },
  { label: (s: Strings) => s.portfolio, url: 'https://alinovruz.tech', shown: 'alinovruz.tech' },
  { label: () => 'LinkedIn', url: 'https://az.linkedin.com/in/ali-novruz-447115356', shown: 'in/ali-novruz' },
  { label: () => 'GitHub', url: 'https://github.com/ali-novruz/', shown: 'ali-novruz' },
  { label: () => 'Instagram', url: 'https://www.instagram.com/ali__novruz/', shown: '@ali__novruz' },
] as const;

const ARROW = '↗';

/** External link: new tab, no opener, no referrer. */
function ext(cls: string, url: string, ...children: (HTMLElement | string)[]) {
  return h(`a.${cls}`, { href: url, target: '_blank', rel: 'noopener noreferrer' }, ...children) as HTMLAnchorElement;
}

export class AuthorCard {
  readonly badge: HTMLButtonElement;
  private dialog: HTMLDialogElement;
  private body: HTMLElement;
  private copyStatus: HTMLElement | null = null;

  constructor() {
    this.badge = h(
      'button.author-badge',
      { type: 'button', 'aria-haspopup': 'dialog' },
      h('span.ab-name', {}, AUTHOR.name),
      h('span.ab-sep', { 'aria-hidden': 'true' }, '·'),
      h('span.ab-label'),
      h('span.ab-arrow', { 'aria-hidden': 'true' }, ARROW),
    ) as HTMLButtonElement;
    this.badge.addEventListener('click', () => this.open());

    this.body = h('div.ac-body');
    this.dialog = h('dialog.author-card', { 'aria-labelledby': 'author-card-name' }, this.body) as HTMLDialogElement;
    // A click on the backdrop lands on the <dialog> itself (its content box is filled by .ac-body).
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) this.dialog.close();
    });
    // Keys typed in the card are the card's: the globe's shortcuts (H, /, arrows…) must not fire underneath.
    this.dialog.addEventListener('keydown', (e) => e.stopPropagation());
    this.dialog.addEventListener('close', () => this.badge.focus({ preventScroll: true }));
    document.body.append(this.dialog);

    this.render();
    onLangChange(() => this.render());
  }

  get isOpen() {
    return this.dialog.open;
  }

  open() {
    if (this.dialog.open) return;
    this.render();
    this.dialog.showModal();
    this.dialog.querySelector<HTMLElement>('.ac-close')?.focus({ preventScroll: true });
  }

  close() {
    if (this.dialog.open) this.dialog.close();
  }

  private render() {
    const s = t();
    this.badge.querySelector('.ab-label')!.textContent = s.badge;
    this.badge.setAttribute('aria-label', s.badgeAria);
    this.badge.title = s.badgeAria;

    const projects = PROJECTS.map((p) =>
      ext('ac-project', p.url, h('span.acp-name', {}, p.name), h('span.acp-desc', {}, p.desc(s)), h('span.acp-host', {}, p.host, h('span.ac-arrow', { 'aria-hidden': 'true' }, ` ${ARROW}`))),
    );
    for (const a of projects) a.setAttribute('aria-label', `${a.querySelector('.acp-name')!.textContent} — ${a.querySelector('.acp-desc')!.textContent} (${s.newTab})`);

    const rows = LINKS.map((l) => {
      const a = ext('ac-link', l.url, h('span.acl-k', {}, l.label(s)), h('span.acl-v', {}, l.shown, h('span.ac-arrow', { 'aria-hidden': 'true' }, ` ${ARROW}`)));
      a.setAttribute('aria-label', `${l.label(s)}: ${l.shown} (${s.newTab})`);
      return h('li', {}, a);
    });

    this.copyStatus = h('span.acm-status', { role: 'status', 'aria-live': 'polite' });
    const copyBtn = h('button.ac-btn', { type: 'button' }, s.copy) as HTMLButtonElement;
    copyBtn.onclick = () => this.copyEmail();
    const mail = h(
      'li.ac-mail',
      {},
      h('span.acl-k', {}, s.contact),
      h('a.acm-addr', { href: `mailto:${AUTHOR.email}` }, AUTHOR.email),
      h('span.acm-actions', {}, copyBtn, h('a.ac-btn', { href: `mailto:${AUTHOR.email}` }, s.write)),
      this.copyStatus,
    );

    const closeBtn = h('button.ac-close', { type: 'button', 'aria-label': s.close, title: `${s.close} (Esc)` }, '×') as HTMLButtonElement;
    closeBtn.onclick = () => this.close();

    this.body.replaceChildren(
      h('header.ac-head', {}, h('p.ac-eyebrow', {}, s.eyebrow), closeBtn),
      h('h2#author-card-name.ac-name', {}, AUTHOR.name),
      h('p.ac-role', {}, s.role),
      h('p.ac-bio', {}, s.bio),
      h('p.ac-section', {}, s.projects),
      h('div.ac-projects', {}, ...projects),
      h('p.ac-section', {}, s.links),
      h('ul.ac-links', {}, ...rows, mail),
      h('p.ac-foot', {}, s.built),
    );
  }

  private async copyEmail() {
    const s = t();
    const status = this.copyStatus!;
    try {
      await navigator.clipboard.writeText(AUTHOR.email);
      status.textContent = s.copied;
      status.classList.remove('err');
    } catch (e) {
      // Clipboard needs a secure context and permission: say so and select the address for a manual copy.
      console.warn('[author] clipboard write failed', e);
      status.textContent = s.copyFailed;
      status.classList.add('err');
      const addr = this.dialog.querySelector('.acm-addr');
      if (addr) getSelection()?.selectAllChildren(addr);
    }
  }
}
