/** Number, date and weather formatting helpers. Dates are always formatted in an explicit time zone. */

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmt0 = (v: number) => nf0.format(v);
export const fmt1 = (v: number) => nf1.format(v);
export const fmt2 = (v: number) => nf2.format(v);

export function fmtAcres(acres?: number): string {
  if (acres == null || !Number.isFinite(acres)) return '—';
  if (acres >= 100_000) return `${nf0.format(Math.round(acres / 1000))}k acres`;
  return `${nf0.format(acres)} acres`;
}

export function fmtMiles(mi: number): string {
  if (!Number.isFinite(mi)) return '—';
  if (mi === 0) return 'You are inside';
  if (mi < 0.1) return '<0.1 mi';
  if (mi < 10) return `${mi.toFixed(1)} mi`;
  return `${nf0.format(Math.round(mi))} mi`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function dtf(timeZone: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = timeZone + JSON.stringify(opts);
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, ...opts });
    formatters.set(key, f);
  }
  return f;
}

type When = Date | number;

/** "6:42 AM" */
export const fmtTime = (d: When, tz: string) => dtf(tz, { hour: 'numeric', minute: '2-digit' }).format(d);
/** "6 AM" */
export const fmtHour = (d: When, tz: string) => dtf(tz, { hour: 'numeric' }).format(d);
/** "Tue, Dec 15" */
export const fmtDay = (d: When, tz: string) => dtf(tz, { weekday: 'short', month: 'short', day: 'numeric' }).format(d);
/** "Tue" */
export const fmtWeekday = (d: When, tz: string) => dtf(tz, { weekday: 'short' }).format(d);
/** "Dec 15" */
export const fmtDate = (d: When, tz: string) => dtf(tz, { month: 'short', day: 'numeric' }).format(d);
/** "Dec 15, 2026" */
export const fmtFullDate = (d: When, tz: string) => dtf(tz, { month: 'short', day: 'numeric', year: 'numeric' }).format(d);
/** "Dec 15, 6:42 AM" */
export const fmtDateTime = (d: When, tz: string) =>
  dtf(tz, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);

/** Short zone name such as "CST" or "MST" at the given instant. */
export function tzAbbrev(tz: string, at: When = Date.now()): string {
  const part = dtf(tz, { timeZoneName: 'short' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? tz;
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** Wind direction (degrees the wind blows FROM) as a 16-point compass label. */
export function compass(deg?: number | null): string {
  if (deg == null || !Number.isFinite(deg)) return '—';
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS[Math.round(norm / 22.5) % 16];
}

const WMO: Record<number, string> = {
  0: 'Clear',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Rain showers',
  82: 'Heavy showers',
  85: 'Snow showers',
  86: 'Snow showers',
  95: 'Thunderstorms',
  96: 'Thunderstorms, hail',
  99: 'Thunderstorms, hail',
};

/** WMO weather interpretation code (Open-Meteo `weather_code`) as text. */
export function wmoText(code?: number | null): string {
  if (code == null) return '—';
  return WMO[code] ?? 'Unknown';
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${nf0.format(n)} ${n === 1 ? one : many}`;
}

/** hPa to inches of mercury. */
export const hpaToInHg = (hpa: number) => hpa * 0.02953;
