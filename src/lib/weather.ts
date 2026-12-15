/**
 * Weather from Open-Meteo (forecast, the last 30 days and the same dates a year
 * earlier) and active alerts from the National Weather Service. All three APIs
 * are free, need no key and allow browser requests.
 */
import { hpaToInHg } from './format.ts';

type Num = number | null;

export interface HourlyWx {
  /** Epoch milliseconds. */
  time: number[];
  temp: Num[];
  humidity: Num[];
  dewPoint: Num[];
  precipProb: Num[];
  precip: Num[];
  code: Num[];
  /** Sea-level pressure in inHg. */
  pressure: Num[];
  cloud: Num[];
  wind: Num[];
  windDir: Num[];
  gust: Num[];
}

export interface DailyWx {
  /** Epoch milliseconds at local midnight. */
  time: number[];
  code: Num[];
  tmax: Num[];
  tmin: Num[];
  precip: Num[];
  precipProbMax: Num[];
  windMax: Num[];
  gustMax: Num[];
  windDirDominant: Num[];
  sunrise: number[];
  sunset: number[];
}

export interface CurrentWx {
  time: number;
  temp: Num;
  feelsLike: Num;
  humidity: Num;
  precip: Num;
  code: Num;
  cloud: Num;
  pressure: Num;
  wind: Num;
  windDir: Num;
  gust: Num;
}

export interface Forecast {
  timezone: string;
  elevationFt: number | null;
  current: CurrentWx;
  hourly: HourlyWx;
  daily: DailyWx;
  /** Index of today in `daily`. */
  todayIndex: number;
}

export interface LastYear {
  time: number[];
  tmax: Num[];
  tmin: Num[];
  precip: Num[];
}

export interface WxAlert {
  id: string;
  event: string;
  headline: string;
  severity: 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';
  urgency: string;
  onset: string | null;
  ends: string | null;
  expires: string | null;
  description: string;
  instruction: string | null;
  areaDesc: string;
  senderName: string;
}

const HOURLY = [
  'temperature_2m',
  'relative_humidity_2m',
  'dew_point_2m',
  'precipitation_probability',
  'precipitation',
  'weather_code',
  'pressure_msl',
  'cloud_cover',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
];
const DAILY = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_sum',
  'precipitation_probability_max',
  'wind_speed_10m_max',
  'wind_gusts_10m_max',
  'wind_direction_10m_dominant',
  'sunrise',
  'sunset',
];
const CURRENT = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'weather_code',
  'cloud_cover',
  'pressure_msl',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
];
const UNITS = 'temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&timeformat=unixtime';

async function getJson<T>(url: string, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
  const r = await fetch(url, { signal, headers });
  if (!r.ok) {
    let reason = `HTTP ${r.status}`;
    try {
      const body = (await r.json()) as { reason?: string; detail?: string };
      reason = body.reason ?? body.detail ?? reason;
    } catch {
      /* keep the status text */
    }
    throw new Error(reason);
  }
  return (await r.json()) as T;
}

type Raw = Record<string, (number | null)[]> & { time: number[] };

const ms = (arr: number[]) => arr.map((s) => s * 1000);
const col = (raw: Raw, key: string): Num[] => raw[key] ?? raw.time.map(() => null);
const pressureCol = (raw: Raw) => col(raw, 'pressure_msl').map((v) => (v == null ? null : hpaToInHg(v)));

export async function fetchForecast(lat: number, lon: number, signal?: AbortSignal): Promise<Forecast> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&current=${CURRENT.join(',')}&hourly=${HOURLY.join(',')}&daily=${DAILY.join(',')}` +
    `&${UNITS}&past_days=30&forecast_days=7`;
  const raw = await getJson<{
    timezone: string;
    elevation?: number;
    current: Record<string, number | null> & { time: number };
    hourly: Raw;
    daily: Raw;
  }>(url, signal);
  const c = raw.current;
  const daily: DailyWx = {
    time: ms(raw.daily.time),
    code: col(raw.daily, 'weather_code'),
    tmax: col(raw.daily, 'temperature_2m_max'),
    tmin: col(raw.daily, 'temperature_2m_min'),
    precip: col(raw.daily, 'precipitation_sum'),
    precipProbMax: col(raw.daily, 'precipitation_probability_max'),
    windMax: col(raw.daily, 'wind_speed_10m_max'),
    gustMax: col(raw.daily, 'wind_gusts_10m_max'),
    windDirDominant: col(raw.daily, 'wind_direction_10m_dominant'),
    sunrise: ms(col(raw.daily, 'sunrise').map((v) => v ?? 0)),
    sunset: ms(col(raw.daily, 'sunset').map((v) => v ?? 0)),
  };
  const now = Date.now();
  let todayIndex = daily.time.findIndex((t, i) => t <= now && (daily.time[i + 1] ?? Infinity) > now);
  if (todayIndex < 0) todayIndex = Math.min(30, daily.time.length - 1);
  return {
    timezone: raw.timezone,
    elevationFt: raw.elevation != null ? raw.elevation * 3.28084 : null,
    current: {
      time: c.time * 1000,
      temp: c.temperature_2m ?? null,
      feelsLike: c.apparent_temperature ?? null,
      humidity: c.relative_humidity_2m ?? null,
      precip: c.precipitation ?? null,
      code: c.weather_code ?? null,
      cloud: c.cloud_cover ?? null,
      pressure: c.pressure_msl != null ? hpaToInHg(c.pressure_msl) : null,
      wind: c.wind_speed_10m ?? null,
      windDir: c.wind_direction_10m ?? null,
      gust: c.wind_gusts_10m ?? null,
    },
    hourly: {
      time: ms(raw.hourly.time),
      temp: col(raw.hourly, 'temperature_2m'),
      humidity: col(raw.hourly, 'relative_humidity_2m'),
      dewPoint: col(raw.hourly, 'dew_point_2m'),
      precipProb: col(raw.hourly, 'precipitation_probability'),
      precip: col(raw.hourly, 'precipitation'),
      code: col(raw.hourly, 'weather_code'),
      pressure: pressureCol(raw.hourly),
      cloud: col(raw.hourly, 'cloud_cover'),
      wind: col(raw.hourly, 'wind_speed_10m'),
      windDir: col(raw.hourly, 'wind_direction_10m'),
      gust: col(raw.hourly, 'wind_gusts_10m'),
    },
    daily,
    todayIndex,
  };
}

/** "YYYY-MM-DD" of an instant in a time zone. */
export function isoDate(t: number, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
}

/** The same calendar date one year earlier (Feb 29 becomes Feb 28). */
export function yearEarlier(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const day = m === 2 && d === 29 ? 28 : d;
  return `${y - 1}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Daily highs, lows and rain for a past date range (ERA5 reanalysis archive). */
export async function fetchArchive(lat: number, lon: number, start: string, end: string, signal?: AbortSignal): Promise<LastYear> {
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&start_date=${start}&end_date=${end}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&${UNITS}`;
  const raw = await getJson<{ daily: Raw }>(url, signal);
  return {
    time: ms(raw.daily.time),
    tmax: col(raw.daily, 'temperature_2m_max'),
    tmin: col(raw.daily, 'temperature_2m_min'),
    precip: col(raw.daily, 'precipitation_sum'),
  };
}

export async function fetchAlerts(lat: number, lon: number, signal?: AbortSignal): Promise<WxAlert[]> {
  const url = `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`;
  const raw = await getJson<{ features: { id: string; properties: Record<string, string | null> }[] }>(url, signal, {
    Accept: 'application/geo+json',
  });
  return raw.features.map((f) => {
    const p = f.properties;
    const sev = p.severity;
    return {
      id: f.id,
      event: p.event ?? 'Alert',
      headline: p.headline ?? '',
      severity: sev === 'Extreme' || sev === 'Severe' || sev === 'Moderate' || sev === 'Minor' ? sev : 'Unknown',
      urgency: p.urgency ?? '',
      onset: p.onset ?? p.effective ?? null,
      ends: p.ends ?? null,
      expires: p.expires ?? null,
      description: p.description ?? '',
      instruction: p.instruction ?? null,
      areaDesc: p.areaDesc ?? '',
      senderName: p.senderName ?? 'National Weather Service',
    };
  });
}

// ---------------------------------------------------------------------------
// Derived summaries

export interface WindowSummary {
  start: number;
  end: number;
  temp: number | null;
  wind: number | null;
  gust: number | null;
  /** Speed-weighted mean direction the wind blows from. */
  dir: number | null;
  precipProb: number | null;
  /** Pressure change across the window, inHg. */
  pressureChange: number | null;
  code: number | null;
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

/** Average conditions over a time window, from the hourly forecast. */
export function summarizeWindow(h: HourlyWx, start: number, end: number): WindowSummary {
  const idx: number[] = [];
  for (let i = 0; i < h.time.length; i++) {
    if (h.time[i] >= start - 30 * 60_000 && h.time[i] <= end + 30 * 60_000) idx.push(i);
  }
  const vals = (a: Num[]) => idx.map((i) => a[i]).filter((v): v is number => v != null);
  let x = 0;
  let y = 0;
  for (const i of idx) {
    const s = h.wind[i];
    const d = h.windDir[i];
    if (s == null || d == null) continue;
    x += s * Math.sin((d * Math.PI) / 180);
    y += s * Math.cos((d * Math.PI) / 180);
  }
  const dir = x === 0 && y === 0 ? null : ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  const p = vals(h.pressure);
  const codes = vals(h.code);
  const probs = vals(h.precipProb);
  const gusts = vals(h.gust);
  return {
    start,
    end,
    temp: mean(vals(h.temp)),
    wind: mean(vals(h.wind)),
    gust: gusts.length ? Math.max(...gusts) : null,
    dir,
    precipProb: probs.length ? Math.max(...probs) : null,
    pressureChange: p.length >= 2 ? p[p.length - 1] - p[0] : null,
    code: codes.length ? Math.max(...codes) : null,
  };
}

export type PressureTrend = 'rising' | 'falling' | 'steady';

/** Pressure tendency over the 3 hours before `at` (±0.02 inHg counts as steady). */
export function pressureTrend(h: HourlyWx, at: number): { trend: PressureTrend; change: number } | null {
  const next = h.time.findIndex((t) => t > at);
  const i = next === -1 ? h.time.length - 1 : next - 1;
  if (i < 3) return null;
  const now = h.pressure[i];
  const before = h.pressure[i - 3];
  if (now == null || before == null) return null;
  const change = now - before;
  return { trend: change >= 0.02 ? 'rising' : change <= -0.02 ? 'falling' : 'steady', change };
}

export interface PastSummary {
  days: number;
  rain: number;
  rainDays: number;
  avgHigh: number | null;
  avgLow: number | null;
  minLow: number | null;
}

export function summarizePast(tmax: Num[], tmin: Num[], precip: Num[]): PastSummary {
  const highs = tmax.filter((v): v is number => v != null);
  const lows = tmin.filter((v): v is number => v != null);
  const rain = precip.filter((v): v is number => v != null);
  return {
    days: tmax.length,
    rain: rain.reduce((a, b) => a + b, 0),
    rainDays: rain.filter((v) => v >= 0.01).length,
    avgHigh: mean(highs),
    avgLow: mean(lows),
    minLow: lows.length ? Math.min(...lows) : null,
  };
}

/** Running total, treating gaps as zero. */
export function cumulative(values: Num[]): number[] {
  let sum = 0;
  return values.map((v) => (sum += v ?? 0));
}
