/**
 * High-resolution PNG Snapshot / Poster controller.
 * Captures the live WebGL 3D scene synchronously at high resolution (up to 4K / 2× DPR)
 * either as a pure interface-free 3D PNG or as a framed Telemetry Poster with an
 * editorial corner stamp (date, UTC clock, focus subject, coordinates, source) in AZ or EN.
 */
import { h, ICONS, moveFocus, svgIcon } from './dom';
import { fmtDate, fmtTime } from './format';
import { AUTHOR } from './author';
import { onLangChange } from './i18n';
import { trb } from './i18n-broadcast';

export type SnapshotMode = 'clean' | 'poster';

export interface SnapshotTelemetry {
  title: string;
  coords: string;
  metric?: string;
  source: string;
  timestampMs: number;
  statusTag: string;
  live: boolean;
  slug: string;
}

export interface SnapshotMeta {
  mode: SnapshotMode;
  width: number;
  height: number;
  filename: string;
  title: string;
  coords: string;
  sizeBytes: number;
}

export interface SnapshotHooks {
  captureCanvas: (scale: number) => HTMLCanvasElement;
  getCaptureSize: (scale: number) => { width: number; height: number };
  getTelemetry: () => SnapshotTelemetry;
  toast: (title: string, body: string) => void;
  tickSound: () => void;
}

const STORAGE_KEY = 'orbital-atlas-snap-mode';

export class SnapshotController {
  menu: HTMLElement;
  flashEl: HTMLElement;
  lastCapture: SnapshotMeta | null = null;
  lastMode: SnapshotMode = 'poster';

  private titleEl = h('div.snap-head');
  private pureTitle = h('b');
  private pureDesc = h('span.dim');
  private posterTitle = h('b');
  private posterDesc = h('span.dim');
  private previewEl = h('div.snap-preview.num');
  private hintEl = h('div.snap-hint');
  private pureBtn: HTMLButtonElement;
  private posterBtn: HTMLButtonElement;
  private openAnchor: HTMLElement | null = null;

  constructor(private hooks: SnapshotHooks) {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'clean' || saved === 'poster') this.lastMode = saved;
    } catch {
      // ignore storage errors
    }

    this.pureBtn = h(
      'button.snap-opt',
      {
        type: 'button',
        onclick: () => {
          this.close();
          void this.capture('clean');
        },
      },
      h('span.snap-ic', {}, svgIcon(ICONS.full, 15)),
      h('span.snap-txt', {}, this.pureTitle, this.pureDesc),
    ) as HTMLButtonElement;

    this.posterBtn = h(
      'button.snap-opt',
      {
        type: 'button',
        onclick: () => {
          this.close();
          void this.capture('poster');
        },
      },
      h('span.snap-ic', {}, svgIcon(ICONS.camera, 15)),
      h('span.snap-txt', {}, this.posterTitle, this.posterDesc),
    ) as HTMLButtonElement;

    this.menu = h(
      'div.snap-menu.glass',
      { hidden: true, role: 'dialog' },
      this.titleEl,
      h('div.snap-opts', {}, this.posterBtn, this.pureBtn),
      this.previewEl,
      this.hintEl,
    );

    this.flashEl = h('div.snap-flash', { 'aria-hidden': 'true' });

    this.applyLocale();
    onLangChange(() => {
      this.applyLocale();
      if (!this.menu.hidden) this.refreshPreview();
    });

    // Close menu when clicking outside
    window.addEventListener('pointerdown', (e) => {
      if (this.menu.hidden) return;
      const t = e.target as Node | null;
      if (t && (this.menu.contains(t) || this.openAnchor?.contains(t))) return;
      this.close();
    });
  }

  get isOpen() {
    return !this.menu.hidden;
  }

  private applyLocale() {
    const s = trb();
    this.menu.setAttribute('aria-label', s.snapMenuAria);
    this.titleEl.textContent = s.snapTitle;
    this.pureTitle.textContent = s.snapPureTitle;
    this.pureDesc.textContent = s.snapPureDesc;
    this.posterTitle.textContent = s.snapPosterTitle;
    this.posterDesc.textContent = s.snapPosterDesc;
    this.hintEl.textContent = s.snapShortcutHint;
  }

  toggleMenu(anchor: HTMLElement) {
    if (!this.menu.hidden && this.openAnchor === anchor) {
      this.close(true);
      return;
    }
    this.openAnchor = anchor;
    this.refreshPreview();
    this.menu.hidden = false;
    this.positionMenu(anchor);
    moveFocus(this.lastMode === 'clean' ? this.pureBtn : this.posterBtn);
  }

  close(restoreFocus = false) {
    const anchor = this.openAnchor;
    this.menu.hidden = true;
    this.openAnchor = null;
    if (restoreFocus && anchor) moveFocus(anchor);
  }

  private positionMenu(anchor: HTMLElement) {
    const r = anchor.getBoundingClientRect();
    const bcBox = anchor.closest('.broadcast')?.getBoundingClientRect();
    const mw = 292;
    const mh = this.menu.offsetHeight || 210;
    const pad = 12;
    let left = r.right - mw;
    if (left < pad) left = pad;
    if (left + mw > window.innerWidth - pad) left = window.innerWidth - mw - pad;
    // Open downward below topbar, or cleanly above the entire broadcast card when triggered from Broadcast Mode
    const openUp = r.top > window.innerHeight * 0.55;
    const topAnchor = bcBox ? bcBox.top : r.top;
    const top = openUp ? Math.max(pad, topAnchor - mh - 10) : Math.min(window.innerHeight - mh - pad, r.bottom + 10);
    this.menu.style.left = `${Math.round(left)}px`;
    this.menu.style.top = `${Math.round(top)}px`;
  }

  private refreshPreview() {
    const tel = this.hooks.getTelemetry();
    const { width, height } = this.hooks.getCaptureSize(2);
    this.previewEl.textContent = `${tel.title} · ${tel.coords} · ${width}×${height} PNG`;
    this.posterBtn.classList.toggle('pref', this.lastMode === 'poster');
    this.pureBtn.classList.toggle('pref', this.lastMode === 'clean');
  }

  /** Render the final PNG canvas (pure 3D or with telemetry poster stamp). */
  async renderCanvas(mode: SnapshotMode, scale = 2): Promise<{ canvas: HTMLCanvasElement; telemetry: SnapshotTelemetry }> {
    try {
      await document.fonts?.ready;
    } catch {
      // ignore font loading race
    }
    const telemetry = this.hooks.getTelemetry();
    const canvas = this.hooks.captureCanvas(scale);
    if (mode === 'poster') {
      this.stampTelemetry(canvas, telemetry);
    }
    return { canvas, telemetry };
  }

  /** Capture, optionally trigger browser PNG download, and show subtle shutter feedback. */
  async capture(mode: SnapshotMode = this.lastMode, download = true): Promise<SnapshotMeta | null> {
    this.lastMode = mode;
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    const s = trb();
    try {
      const { canvas, telemetry } = await this.renderCanvas(mode, 2);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
      if (!blob) throw new Error('PNG encoding failed');

      const d = new Date(telemetry.timestampMs);
      const stamp = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`;
      const slug = telemetry.slug.replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'view';
      const filename = `orbital-atlas-${slug}-${mode === 'poster' ? 'poster' : '3d'}-${stamp}.png`;

      if (download) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }

      this.hooks.tickSound();
      this.shutterFlash();
      this.lastCapture = {
        mode,
        width: canvas.width,
        height: canvas.height,
        filename,
        title: telemetry.title,
        coords: telemetry.coords,
        sizeBytes: blob.size,
      };
      this.hooks.toast(s.snapToastSaved(mode), s.snapToastMeta(canvas.width, canvas.height));
      return this.lastCapture;
    } catch (err) {
      console.warn('[snapshot]', err);
      this.hooks.toast(s.snapToastError, '');
      return null;
    }
  }

  private shutterFlash() {
    this.flashEl.classList.remove('on');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('on');
  }

  /** Burns an editorial telemetry stamp cleanly into the bottom margin of the high-res PNG. */
  private stampTelemetry(canvas: HTMLCanvasElement, tel: SnapshotTelemetry) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    const k = Math.max(0.65, Math.min(2.2, Math.min(W / 1920, H / 1080)));
    const padX = Math.round(52 * k);
    const padY = Math.round(44 * k);

    ctx.save();

    // Soft bottom vignette scrim so telemetry reads clearly over bright sunlit clouds or dark space
    const scrimH = Math.round(Math.max(175 * k, H * 0.16));
    const grad = ctx.createLinearGradient(0, H - scrimH, 0, H);
    grad.addColorStop(0, 'rgba(2, 5, 12, 0)');
    grad.addColorStop(0.45, 'rgba(2, 5, 12, 0.34)');
    grad.addColorStop(1, 'rgba(2, 5, 12, 0.76)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, H - scrimH, W, scrimH);

    // Subtle hairline framing rule above the stamp text
    const ruleY = H - padY - Math.round(92 * k);
    ctx.strokeStyle = 'rgba(170, 196, 232, 0.22)';
    ctx.lineWidth = Math.max(1, Math.round(1.2 * k));
    ctx.beginPath();
    ctx.moveTo(padX, ruleY);
    ctx.lineTo(W - padX, ruleY);
    ctx.stroke();

    const sans = `'IBM Plex Sans', system-ui, sans-serif`;
    const serif = `'Source Serif 4 Variable', Georgia, serif`;
    const mono = `'IBM Plex Mono', ui-monospace, monospace`;

    // Bottom-left: live dot + status/date eyebrow
    const eyebrowY = H - padY - Math.round(62 * k);
    const dotR = Math.max(3, 4 * k);
    ctx.beginPath();
    ctx.arc(padX + dotR, eyebrowY - Math.round(4 * k), dotR, 0, Math.PI * 2);
    ctx.fillStyle = tel.live ? '#e0a64b' : '#8a97aa';
    ctx.fill();

    ctx.font = `500 ${Math.round(13 * k)}px ${mono}`;
    ctx.fillStyle = '#cfd8e4';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const eyebrow = `${tel.statusTag}   ·   ${fmtDate(tel.timestampMs)}   ·   ${fmtTime(tel.timestampMs, true)}`;
    ctx.fillText(eyebrow, padX + dotR * 2 + Math.round(10 * k), eyebrowY);

    // Focus subject title (upright cartographic serif)
    const titleY = H - padY - Math.round(24 * k);
    ctx.font = `400 ${Math.round(31 * k)}px ${serif}`;
    ctx.fillStyle = '#eceff4';
    const maxTitleW = W - padX * 2 - Math.round(340 * k);
    ctx.fillText(truncateCanvasText(ctx, tel.title, Math.max(240, maxTitleW)), padX, titleY);

    // Coordinates & orbital telemetry line
    const subY = H - padY;
    ctx.font = `400 ${Math.round(13.5 * k)}px ${mono}`;
    ctx.fillStyle = '#9aa5b4';
    const coordLine = tel.metric ? `${tel.coords}   ·   ${tel.metric}` : tel.coords;
    ctx.fillText(coordLine, padX, subY);

    // Bottom-right signature & scientific source attribution
    ctx.textAlign = 'right';
    ctx.font = `400 ${Math.round(21 * k)}px ${serif}`;
    ctx.fillStyle = 'rgba(236, 239, 244, 0.92)';
    ctx.fillText('Orbital Atlas', W - padX, titleY);

    ctx.font = `500 ${Math.round(11.5 * k)}px ${sans}`;
    ctx.fillStyle = 'rgba(154, 165, 180, 0.85)';
    ctx.fillText(tel.source.toUpperCase(), W - padX, subY);

    // Author imprint, on the eyebrow line above the wordmark (the right-hand column reads imprint / title / source).
    ctx.font = `400 ${Math.round(12 * k)}px ${mono}`;
    ctx.fillStyle = 'rgba(174, 185, 200, 0.78)';
    ctx.fillText(AUTHOR.siteShort, W - padX, eyebrowY);

    ctx.restore();
  }
}

function truncateCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 4 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out.trimEnd()}…`;
}
