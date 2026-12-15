import { useMemo, useState, type ReactNode } from 'react';
import { compass, fmt0, fmt2, fmtDate, fmtDateTime, fmtDay, fmtHour, fmtTime, fmtWeekday, tzAbbrev, wmoText } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import {
  cumulative,
  fetchAlerts,
  fetchArchive,
  fetchForecast,
  isoDate,
  pressureTrend,
  summarizePast,
  summarizeWindow,
  yearEarlier,
  type Forecast,
  type WxAlert,
} from '../lib/weather.ts';
import type { LandFeature } from '../types.ts';
import { LineChart, type Band } from './charts/LineChart.tsx';
import { Sparkline } from './charts/Sparkline.tsx';
import { StatusBadge, type StatusLevel } from './StatusBadge.tsx';

const deg = (v: number | null | undefined) => (v == null ? '—' : `${fmt0(v)}°`);
const mph = (v: number | null | undefined) => (v == null ? '—' : `${fmt0(v)} mph`);
const inches = (v: number | null | undefined) => (v == null ? '—' : `${fmt2(v)} in`);
const pct = (v: number | null | undefined) => (v == null ? '—' : `${fmt0(v)}%`);

export function Section({ title, note, children, actions }: { title: string; note?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="panel-section">
      <div className="section-head">
        <h3>{title}</h3>
        {actions}
      </div>
      {note && <p className="section-note">{note}</p>}
      {children}
    </section>
  );
}

export function TableToggle({ table, onChange }: { table: boolean; onChange: (t: boolean) => void }) {
  return (
    <button type="button" className="link-button" onClick={() => onChange(!table)} aria-pressed={table}>
      {table ? 'Show chart' : 'Show table'}
    </button>
  );
}

export function Loading({ what }: { what: string }) {
  return (
    <p className="loading" role="status">
      <span className="spinner" aria-hidden="true" /> Loading {what}…
    </p>
  );
}

export function ErrorNote({ what, error, retry }: { what: string; error: Error; retry?: () => void }) {
  return (
    <p className="error-note" role="alert">
      Couldn’t load {what}: {error.message}.{' '}
      {retry && (
        <button type="button" className="link-button" onClick={retry}>
          Try again
        </button>
      )}
    </p>
  );
}

const ALERT_LEVEL: Record<WxAlert['severity'], StatusLevel> = {
  Extreme: 'critical',
  Severe: 'critical',
  Moderate: 'serious',
  Minor: 'warning',
  Unknown: 'neutral',
};

function Alerts({ lat, lon }: { lat: number; lon: number }) {
  const alerts = useAsync((signal) => fetchAlerts(lat, lon, signal), [lat, lon]);
  const [open, setOpen] = useState<string | null>(null);
  if (alerts.status === 'loading') return null;
  if (alerts.status === 'error') return <p className="section-note">NWS alerts unavailable ({alerts.error.message}).</p>;
  if (!alerts.data.length) return <p className="section-note">No active National Weather Service alerts for this spot.</p>;
  return (
    <ul className="alert-list">
      {alerts.data.map((a) => (
        <li key={a.id} className="alert">
          <div className="alert-head">
            <StatusBadge level={ALERT_LEVEL[a.severity]} label={a.severity === 'Unknown' ? 'Alert' : a.severity} />
            <strong>{a.event}</strong>
          </div>
          {a.headline && <p className="alert-headline">{a.headline}</p>}
          <button type="button" className="link-button" onClick={() => setOpen(open === a.id ? null : a.id)} aria-expanded={open === a.id}>
            {open === a.id ? 'Hide details' : 'Details'}
          </button>
          {open === a.id && (
            <div className="alert-body">
              <p>{a.description}</p>
              {a.instruction && <p>{a.instruction}</p>}
              <p className="section-note">{a.senderName}</p>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Stat({ label, value, sub, children }: { label: string; value: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
      {children}
    </div>
  );
}

function Current({ fc }: { fc: Forecast }) {
  const c = fc.current;
  const tz = fc.timezone;
  const trend = pressureTrend(fc.hourly, c.time);
  const nowIdx = fc.hourly.time.findIndex((t) => t > c.time);
  const last24 = fc.hourly.pressure.slice(Math.max(0, nowIdx - 24), nowIdx);
  const today = fc.todayIndex;
  const arrow = trend ? (trend.trend === 'rising' ? '↑' : trend.trend === 'falling' ? '↓' : '→') : '';
  return (
    <Section title="Right now" note={`At the center of this land · ${fmtTime(c.time, tz)} ${tzAbbrev(tz, c.time)}`}>
      <div className="stat-grid">
        <Stat label="Temperature" value={deg(c.temp)} sub={`Feels like ${deg(c.feelsLike)}`} />
        <Stat label="Wind" value={mph(c.wind)} sub={`From ${compass(c.windDir)} · gusts ${mph(c.gust)}`} />
        <Stat
          label="Pressure"
          value={c.pressure == null ? '—' : `${fmt2(c.pressure)} inHg`}
          sub={trend ? `${arrow} ${trend.trend[0].toUpperCase()}${trend.trend.slice(1)} (${trend.change >= 0 ? '+' : ''}${fmt2(trend.change)} in 3 h)` : undefined}
        >
          <Sparkline values={last24} label="Pressure over the last 24 hours" />
        </Stat>
        <Stat label="Sky" value={wmoText(c.code)} sub={`${pct(c.cloud)} cloud cover`} />
        <Stat label="Humidity" value={pct(c.humidity)} sub={`Dew point ${deg(fc.hourly.dewPoint[Math.max(0, nowIdx - 1)])}`} />
        <Stat
          label="Today"
          value={`${deg(fc.daily.tmax[today])} / ${deg(fc.daily.tmin[today])}`}
          sub={`Rain ${pct(fc.daily.precipProbMax[today])} · ${inches(fc.daily.precip[today])}`}
        />
      </div>
    </Section>
  );
}

function Daily({ fc }: { fc: Forecast }) {
  const tz = fc.timezone;
  const d = fc.daily;
  const idx = d.time.map((_, i) => i).filter((i) => i >= fc.todayIndex);
  const lo = Math.min(...idx.map((i) => d.tmin[i] ?? Infinity));
  const hi = Math.max(...idx.map((i) => d.tmax[i] ?? -Infinity));
  const span = hi - lo || 1;
  return (
    <Section title="7-day forecast">
      <table className="data-table forecast-table">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Sky</th>
            <th scope="col" className="num">
              Low – high
            </th>
            <th scope="col" className="num">
              Rain
            </th>
            <th scope="col" className="num">
              Wind
            </th>
          </tr>
        </thead>
        <tbody>
          {idx.map((i) => {
            const tmin = d.tmin[i];
            const tmax = d.tmax[i];
            return (
              <tr key={d.time[i]}>
                <th scope="row">{i === fc.todayIndex ? 'Today' : fmtWeekday(d.time[i], tz)}</th>
                <td className="sky">{wmoText(d.code[i])}</td>
                <td className="num range-cell">
                  <span className="range-value">{deg(tmin)}</span>
                  <span className="range-track" aria-hidden="true">
                    {tmin != null && tmax != null && (
                      <span className="range-bar" style={{ left: `${((tmin - lo) / span) * 100}%`, width: `${Math.max(4, ((tmax - tmin) / span) * 100)}%` }} />
                    )}
                  </span>
                  <span className="range-value">{deg(tmax)}</span>
                </td>
                <td className="num">
                  {pct(d.precipProbMax[i])}
                  {(d.precip[i] ?? 0) >= 0.01 && <div className="cell-sub">{inches(d.precip[i])}</div>}
                </td>
                <td className="num">
                  {compass(d.windDirDominant[i])} {fmt0(d.windMax[i] ?? 0)}
                  <div className="cell-sub">gust {fmt0(d.gustMax[i] ?? 0)}</div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

function HuntWindows({ fc }: { fc: Forecast }) {
  const tz = fc.timezone;
  const d = fc.daily;
  const rows = d.time
    .map((t, i) => ({ t, i }))
    .filter(({ i }) => i >= fc.todayIndex && d.sunrise[i] && d.sunset[i] && d.sunset[i] + 30 * 60_000 > Date.now())
    .map(({ t, i }) => ({
      t,
      am: summarizeWindow(fc.hourly, d.sunrise[i] - 30 * 60_000, d.sunrise[i] + 150 * 60_000),
      pm: summarizeWindow(fc.hourly, d.sunset[i] - 150 * 60_000, d.sunset[i] + 30 * 60_000),
      sunrise: d.sunrise[i],
      sunset: d.sunset[i],
    }));
  const now = Date.now();
  const cell = (w: ReturnType<typeof summarizeWindow>, past: boolean, sunLabel: string) =>
    past ? (
      <td className="muted">Past</td>
    ) : (
      <td>
        <div>
          {deg(w.temp)} · {compass(w.dir)} {w.wind == null ? '' : fmt0(w.wind)} mph
        </div>
        <div className="cell-sub">
          {sunLabel} · rain {pct(w.precipProb)}
        </div>
        {w.pressureChange != null && Math.abs(w.pressureChange) >= 0.02 && (
          <div className="cell-sub">Pressure {w.pressureChange > 0 ? 'rising' : 'falling'}</div>
        )}
      </td>
    );
  return (
    <Section
      title="Hunt windows"
      note="Average conditions for the first and last few hours of legal light: 30 minutes before sunrise to 2½ hours after, and 2½ hours before sunset to 30 minutes after. Wind is the direction it blows from: set up downwind of where you expect game."
    >
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Morning</th>
            <th scope="col">Evening</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.t}>
              <th scope="row">{fmtWeekday(r.t, tz)}</th>
              {cell(r.am, r.am.end < now, `Sunrise ${fmtTime(r.sunrise, tz)}`)}
              {cell(r.pm, r.pm.end < now, `Sunset ${fmtTime(r.sunset, tz)}`)}
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function Hourly({ fc }: { fc: Forecast }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const tz = fc.timezone;
  const h = fc.hourly;
  const now = fc.current.time;
  const start = Math.max(0, h.time.findIndex((t) => t >= now - 12 * 3600_000));
  const sl = <T,>(a: T[]) => a.slice(start);
  const times = sl(h.time);
  const midnights = fc.daily.time.filter((t) => t > times[0] && t < times[times.length - 1]);
  const nights: Band[] = fc.daily.time.map((_, i) => ({ start: fc.daily.sunset[i], end: fc.daily.sunrise[i + 1] ?? fc.daily.sunset[i] + 12 * 3600_000 }));
  const common = {
    times,
    xTicks: midnights,
    xTickFormat: (t: number) => fmtWeekday(t, tz),
    tooltipTime: (t: number) => `${fmtDay(t, tz)}, ${fmtHour(t, tz)}`,
    hoverIndex: hover,
    onHover: setHover,
    bands: nights,
    now,
    rightMargin: 46,
  };
  return (
    <Section
      title="Hourly forecast"
      note="Shaded columns are night. Hover or touch a chart to read every chart at that hour."
      actions={<TableToggle table={table} onChange={setTable} />}
    >
      {table ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col" className="num">
                  Temp
                </th>
                <th scope="col" className="num">
                  Wind
                </th>
                <th scope="col" className="num">
                  Pressure
                </th>
                <th scope="col" className="num">
                  Rain
                </th>
              </tr>
            </thead>
            <tbody>
              {times.map((t, k) =>
                k % 3 === 0 ? (
                  <tr key={t}>
                    <th scope="row">{fmtDateTime(t, tz)}</th>
                    <td className="num">{deg(h.temp[start + k])}</td>
                    <td className="num">
                      {compass(h.windDir[start + k])} {fmt0(h.wind[start + k] ?? 0)} (g {fmt0(h.gust[start + k] ?? 0)})
                    </td>
                    <td className="num">{h.pressure[start + k] == null ? '—' : fmt2(h.pressure[start + k]!)}</td>
                    <td className="num">{pct(h.precipProb[start + k])}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="small-multiples">
          <LineChart {...common} title="Temperature" unit="°F" series={[{ key: 't', label: 'Temperature', values: sl(h.temp), tone: 'accent' }]} format={(v) => `${fmt0(v)}°`} />
          <LineChart
            {...common}
            title="Wind"
            unit="mph"
            endLabels
            include={[0]}
            series={[
              { key: 'w', label: 'Wind', values: sl(h.wind), tone: 'accent' },
              { key: 'g', label: 'Gusts', values: sl(h.gust), tone: 'muted' },
            ]}
            format={(v) => `${fmt0(v)} mph`}
            tickFormat={(v) => fmt0(v)}
          />
          <LineChart
            {...common}
            title="Pressure"
            unit="inHg"
            series={[{ key: 'p', label: 'Pressure', values: sl(h.pressure), tone: 'accent' }]}
            format={(v) => fmt2(v)}
            tickFormat={(v) => v.toFixed(2)}
          />
          <LineChart
            {...common}
            title="Chance of rain"
            unit="%"
            include={[0, 100]}
            height={72}
            series={[{ key: 'r', label: 'Chance of rain', values: sl(h.precipProb), tone: 'accent', area: true }]}
            format={(v) => `${fmt0(v)}%`}
            tickFormat={(v) => fmt0(v)}
          />
        </div>
      )}
    </Section>
  );
}

function Past({ fc, lat, lon }: { fc: Forecast; lat: number; lon: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const tz = fc.timezone;
  const d = fc.daily;
  const end = fc.todayIndex;
  const times = d.time.slice(0, end);
  const startIso = times.length ? yearEarlier(isoDate(times[0], tz)) : '';
  const endIso = times.length ? yearEarlier(isoDate(times[times.length - 1], tz)) : '';
  const last = useAsync((signal) => fetchArchive(lat, lon, startIso, endIso, signal), [lat, lon, startIso, endIso]);
  const tmax = d.tmax.slice(0, end);
  const tmin = d.tmin.slice(0, end);
  const rain = d.precip.slice(0, end);
  const now = summarizePast(tmax, tmin, rain);
  const ly = last.status === 'ok' ? last.data : null;
  // Align last year's days with this year's by position (same calendar dates).
  const lyMax = times.map((_, i) => ly?.tmax[i] ?? null);
  const lyMin = times.map((_, i) => ly?.tmin[i] ?? null);
  const lyRain = times.map((_, i) => ly?.precip[i] ?? null);
  const then = ly ? summarizePast(lyMax, lyMin, lyRain) : null;
  const weekly = times.filter((_, i) => i % 7 === 0);
  const common = {
    times,
    xTicks: weekly,
    xTickFormat: (t: number) => fmtDate(t, tz),
    tooltipTime: (t: number) => fmtDay(t, tz),
    hoverIndex: hover,
    onHover: setHover,
    endLabels: !!ly,
    rightMargin: 70,
  };
  const diff = (a: number | null, b: number | null | undefined, f: (v: number) => string) =>
    a == null || b == null ? undefined : `${a - b >= 0 ? '+' : '−'}${f(Math.abs(a - b))} vs last year`;
  if (!times.length) return null;
  return (
    <Section
      title="Last 30 days"
      note={`${fmtDate(times[0], tz)} – ${fmtDate(times[times.length - 1], tz)}, compared with the same dates a year earlier. Recent rain and cold fronts move game and fill (or dry up) water holes.`}
      actions={<TableToggle table={table} onChange={setTable} />}
    >
      <div className="stat-grid">
        <Stat label="Rain" value={inches(now.rain)} sub={diff(now.rain, then?.rain, (v) => `${fmt2(v)} in`) ?? `${now.rainDays} days with rain`} />
        <Stat label="Average high" value={deg(now.avgHigh)} sub={diff(now.avgHigh, then?.avgHigh, (v) => `${fmt0(v)}°`)} />
        <Stat label="Average low" value={deg(now.avgLow)} sub={diff(now.avgLow, then?.avgLow, (v) => `${fmt0(v)}°`)} />
        <Stat label="Coldest night" value={deg(now.minLow)} sub={then?.minLow != null ? `${deg(then.minLow)} last year` : undefined} />
      </div>
      {last.status === 'error' && <ErrorNote what="last year’s weather" error={last.error} retry={last.reload} />}
      {table ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col" className="num">
                  High
                </th>
                <th scope="col" className="num">
                  Low
                </th>
                <th scope="col" className="num">
                  Rain
                </th>
                <th scope="col" className="num">
                  High, last yr
                </th>
                <th scope="col" className="num">
                  Rain, last yr
                </th>
              </tr>
            </thead>
            <tbody>
              {times.map((t, i) => (
                <tr key={t}>
                  <th scope="row">{fmtDate(t, tz)}</th>
                  <td className="num">{deg(tmax[i])}</td>
                  <td className="num">{deg(tmin[i])}</td>
                  <td className="num">{inches(rain[i])}</td>
                  <td className="num">{deg(lyMax[i])}</td>
                  <td className="num">{inches(lyRain[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="small-multiples">
          <LineChart
            {...common}
            title="Daily high"
            unit="°F"
            series={[
              { key: 'now', label: 'This year', values: tmax, tone: 'accent' },
              ...(ly ? [{ key: 'ly', label: 'Last year', values: lyMax, tone: 'muted' as const }] : []),
            ]}
            format={(v) => `${fmt0(v)}°`}
          />
          <LineChart
            {...common}
            title="Daily low"
            unit="°F"
            series={[
              { key: 'now', label: 'This year', values: tmin, tone: 'accent' },
              ...(ly ? [{ key: 'ly', label: 'Last year', values: lyMin, tone: 'muted' as const }] : []),
            ]}
            format={(v) => `${fmt0(v)}°`}
            include={[32]}
          />
          <LineChart
            {...common}
            title="Rain, running total"
            unit="in"
            include={[0]}
            series={[
              { key: 'now', label: 'This year', values: cumulative(rain), tone: 'accent' },
              ...(ly ? [{ key: 'ly', label: 'Last year', values: cumulative(lyRain), tone: 'muted' as const }] : []),
            ]}
            format={(v) => `${fmt2(v)} in`}
            tickFormat={(v) => (v < 10 ? v.toFixed(1) : fmt0(v))}
          />
        </div>
      )}
    </Section>
  );
}

export function WeatherPanel({ land }: { land: LandFeature }) {
  const [lon, lat] = land.properties.center;
  const fc = useAsync((signal) => fetchForecast(lat, lon, signal), [lat, lon]);
  const body = useMemo(() => {
    if (fc.status === 'loading') return <Loading what="the forecast" />;
    if (fc.status === 'error') return <ErrorNote what="the forecast" error={fc.error} retry={fc.reload} />;
    const data = fc.data;
    return (
      <>
        <Current fc={data} />
        <Daily fc={data} />
        <HuntWindows fc={data} />
        <Hourly fc={data} />
        <Past fc={data} lat={lat} lon={lon} />
      </>
    );
  }, [fc, lat, lon]);
  return (
    <div className="tab-body">
      <Section title="Weather alerts">
        <Alerts lat={lat} lon={lon} />
      </Section>
      {body}
      <p className="source-note">
        Forecast and past weather: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (NOAA and ECMWF
        models; past days use the forecast archive, last year uses ERA5 reanalysis). Alerts:{' '}
        <a href="https://www.weather.gov/" target="_blank" rel="noopener noreferrer">National Weather Service</a>.
      </p>
    </div>
  );
}
