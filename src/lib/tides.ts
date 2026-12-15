/**
 * Tide predictions and measured water levels from NOAA CO-OPS, fetched in the
 * browser (the API allows CORS). Heights are feet above mean lower low water
 * (MLLW); times are requested in GMT and shown in Texas time.
 */
const DATAGETTER = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
const HOUR = 3600_000;

export interface TideReading {
  t: number;
  v: number;
}

export interface TideTurn extends TideReading {
  high: boolean;
}

/** "2026-12-15 09:21" (GMT) → epoch ms, or NaN. */
export function parseGmt(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(s.trim());
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : NaN;
}

/** Epoch ms → "20261215 06:00" (GMT), the API's begin_date format. */
export function gmtStamp(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export function coopsUrl(params: Record<string, string>): URL {
  const url = new URL(DATAGETTER);
  const all = { ...params, datum: 'MLLW', time_zone: 'gmt', units: 'english', format: 'json', application: 'TexasPublicHuntingMap' };
  for (const [k, v] of Object.entries(all)) url.searchParams.set(k, v);
  return url;
}

async function coops<T>(params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const r = await fetch(coopsUrl(params), { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = (await r.json()) as T & { error?: { message?: string } };
  if (data?.error) throw new Error(String(data.error.message ?? 'NOAA returned an error').replace(/\.\s*$/, ''));
  return data;
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v));

function readings(rows: { t: string; v: string }[] | undefined): TideReading[] {
  return (rows ?? []).map((r) => ({ t: parseGmt(r.t), v: num(r.v) })).filter((r) => Number.isFinite(r.t) && Number.isFinite(r.v));
}

/** High and low tides for `hours` from `begin`. Every station has these. */
export async function fetchTurns(station: string, begin: number, hours: number, signal?: AbortSignal): Promise<TideTurn[]> {
  const params = { product: 'predictions', interval: 'hilo', station, begin_date: gmtStamp(begin), range: String(hours) };
  const data = await coops<{ predictions?: { t: string; v: string; type: string }[] }>(params, signal);
  return (data.predictions ?? [])
    .map((p) => ({ t: parseGmt(p.t), v: num(p.v), high: p.type === 'H' }))
    .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.v));
}

/** Predicted height every hour (reference stations only). */
export async function fetchHourly(station: string, begin: number, hours: number, signal?: AbortSignal): Promise<TideReading[]> {
  const params = { product: 'predictions', interval: 'h', station, begin_date: gmtStamp(begin), range: String(hours) };
  return readings((await coops<{ predictions?: { t: string; v: string }[] }>(params, signal)).predictions);
}

/** Measured water level every 6 minutes. */
export async function fetchMeasured(station: string, begin: number, hours: number, signal?: AbortSignal): Promise<TideReading[]> {
  const params = { product: 'water_level', station, begin_date: gmtStamp(begin), range: String(hours) };
  return readings((await coops<{ data?: { t: string; v: string }[] }>(params, signal)).data);
}

/**
 * The reading nearest each grid time, if one lies within `tolMs` (null otherwise).
 * Gauges skip a 6-minute reading now and then, so measured levels use a tolerance.
 */
export function onGrid(times: number[], rows: TideReading[], tolMs = 0): (number | null)[] {
  const sorted = [...rows].sort((a, b) => a.t - b.t);
  let j = 0;
  return times.map((t) => {
    while (j < sorted.length - 1 && Math.abs(sorted[j + 1].t - t) <= Math.abs(sorted[j].t - t)) j++;
    const r = sorted[j];
    return r && Math.abs(r.t - t) <= tolMs ? r.v : null;
  });
}

/** Linear interpolation of a reading series at time t (null outside it). */
export function interpolate(rows: TideReading[], t: number): number | null {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    if (t >= a.t && t <= b.t) return b.t === a.t ? a.v : a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
  }
  return null;
}

/** An hourly grid of `hours` + 1 times starting at `start`. */
export const hourGrid = (start: number, hours: number) => Array.from({ length: hours + 1 }, (_, i) => start + i * HOUR);
