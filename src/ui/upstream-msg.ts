/**
 * Plain-language (AZ / EN) reasons for missing Open-Meteo data, from the gateway's error codes
 * (`codes` / `retryAt` in /api/climate). The raw upstream text stays available as a tooltip.
 */
import { getLang } from './i18n';

export type UpstreamCode = 'quota' | 'unreachable' | 'upstream';
export type UpstreamWhat = 'normals' | 'weather';

const pad = (n: number) => String(n).padStart(2, '0');

/** "04:00", "tomorrow 04:00" / "sabah 04:00", or a dated time further out — in the viewer's local time. */
function when(ms: number, az: boolean) {
  const d = new Date(ms);
  const now = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400_000);
  if (days <= 0) return hm;
  if (days === 1) return `${az ? 'sabah' : 'tomorrow'} ${hm}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}

export function upstreamReason(code: UpstreamCode | null | undefined, what: UpstreamWhat, retryAt?: number | null): string {
  const az = getLang() === 'az';
  // A window that has already ended (panel left open, clock skew) gets no time at all rather than a past one.
  const t = retryAt && retryAt > Date.now() ? when(retryAt, az) : null;
  if (code === 'quota') {
    if (what === 'normals')
      return az
        ? `Open-Meteo ERA5 arxivinin sorğu limiti dolub.${t ? ` Yeni məkanların iqlim normalları bu vaxtdan sonra gələcək: ${t}.` : ''} Əvvəl açılmış məkanlar yerli keşdən yüklənir.`
        : `Open-Meteo's ERA5 archive request quota is used up.${t ? ` Normals for new places return after ${t}.` : ''} Places opened before load from the local cache.`;
    return az
      ? `Open-Meteo sorğu limiti dolub.${t ? ` Canlı hava bu vaxtdan sonra bərpa olunacaq: ${t}.` : ''}`
      : `Open-Meteo's request quota is used up.${t ? ` Live weather returns after ${t}.` : ''}`;
  }
  if (code === 'unreachable')
    return what === 'normals'
      ? az
        ? 'Open-Meteo ERA5 arxivinə hazırda çatmaq olmur; bir azdan yenidən yoxlayın.'
        : 'Open-Meteo’s ERA5 archive cannot be reached right now; try again in a minute.'
      : az
        ? 'Open-Meteo-ya hazırda çatmaq olmur; bir azdan yenidən yoxlayın.'
        : 'Open-Meteo cannot be reached right now; try again in a minute.';
  return what === 'normals'
    ? az
      ? 'Open-Meteo ERA5 arxivi xəta qaytardı.'
      : 'Open-Meteo’s ERA5 archive returned an error.'
    : az
      ? 'Open-Meteo xəta qaytardı.'
      : 'Open-Meteo returned an error.';
}

/** Title for a missing ERA5 normals box. */
export const normalsMissingTitle = () => (getLang() === 'az' ? 'ERA5 iqlim normalları yoxdur' : 'ERA5 climate normals unavailable');
