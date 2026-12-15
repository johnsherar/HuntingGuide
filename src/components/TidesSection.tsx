/**
 * Tides for coastal lands: highs and lows for three days, and a chart of the
 * predicted tide with the measured water level, which on the Texas coast often
 * says more than the tide does (wind moves the water).
 */
import { useState } from 'react';
import { dayAstro, localMidnight } from '../lib/astro.ts';
import { loadTides } from '../lib/data.ts';
import { fmt1, fmt2, fmtDay, fmtHour, fmtTime, fmtWeekday } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import { fetchHourly, fetchMeasured, fetchTurns, hourGrid, interpolate, onGrid, type TideReading, type TideTurn } from '../lib/tides.ts';
import type { LandFeature, TideStation } from '../types.ts';
import { LineChart, type Band, type LineSeries } from './charts/LineChart.tsx';
import { ErrorNote, Loading, Section, TableToggle } from './WeatherPanel.tsx';

const TZ = 'America/Chicago';
const HOUR = 3600_000;

/** Feet with two decimals (Texas tides are often a few tenths of a foot) and a true minus sign. */
export const ft = (v: number) => `${v <= -0.005 ? '−' : ''}${fmt2(Math.abs(v))} ft`;

type NearStation = TideStation & { miles: number };

interface TideData {
  now: number;
  start: number;
  turns: TideTurn[];
  hourly: TideReading[] | null;
  measured: TideReading[] | null;
}

/** "Today", "Tomorrow" or "Thu", for the local day of t. */
function dayWord(t: number, now: number): string {
  const day = (x: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  if (day(t) === day(now)) return 'Today';
  if (day(t) === day(now + 24 * HOUR)) return 'Tomorrow';
  return fmtWeekday(t, TZ);
}

function TurnsTable({ turns, now }: { turns: TideTurn[]; now: number }) {
  const days: { key: string; turns: TideTurn[] }[] = [];
  for (const t of turns) {
    const key = fmtDay(t.t, TZ);
    if (days[days.length - 1]?.key === key) days[days.length - 1].turns.push(t);
    else days.push({ key, turns: [t] });
  }
  return (
    <table className="data-table tide-table">
      <caption>High and low tides</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Tide</th>
          <th scope="col">Time</th>
          <th scope="col" className="num">
            Height
          </th>
        </tr>
      </thead>
      {days.map((d) => (
        <tbody key={d.key}>
          {d.turns.map((t, i) => (
            <tr key={t.t} className={t.t < now ? 'is-past' : undefined}>
              {i === 0 && (
                <th scope="rowgroup" rowSpan={d.turns.length}>
                  {dayWord(t.t, now)}
                  <div className="cell-sub">{fmtDay(t.t, TZ).replace(/^\w+, /, '')}</div>
                </th>
              )}
              <td>{t.high ? 'High' : 'Low'}</td>
              <td>{fmtTime(t.t, TZ)}</td>
              <td className="num">{ft(t.v)}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function nights(station: TideStation, from: number, to: number): Band[] {
  const pt: [number, number] = [station.lon, station.lat];
  const days = [-2, -1, 0, 1, 2, 3].map((i) => dayAstro(localMidnight(TZ, i), pt));
  return days.slice(0, -1).map((d, i) => ({ start: d.sunset.getTime(), end: days[i + 1].sunrise.getTime() })).filter((b) => b.end > from && b.start < to);
}

function TideChart({ station, data }: { station: TideStation; data: TideData }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const hours = data.hourly ? 72 : 24;
  const times = hourGrid(data.start, hours);
  const series: LineSeries[] = [];
  if (data.hourly) series.push({ key: 'p', label: 'Predicted', values: onGrid(times, data.hourly), tone: 'muted' });
  if (data.measured?.length) series.push({ key: 'm', label: 'Measured', values: onGrid(times, data.measured, 18 * 60_000), tone: 'accent' });
  if (!series.length || series.every((s) => s.values.every((v) => v == null))) return null;
  const midnights = [-1, 0, 1, 2, 3].map((i) => localMidnight(TZ, i).getTime()).filter((t) => t > times[0] && t < times[times.length - 1]);
  return (
    <>
      <div className="chart-head">
        <TableToggle table={table} onChange={setTable} />
      </div>
      {table ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="num">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {times.map((t, i) =>
                series.some((s) => s.values[i] != null) ? (
                  <tr key={t}>
                    <th scope="row">
                      {fmtDay(t, TZ)}, {fmtHour(t, TZ)}
                    </th>
                    {series.map((s) => (
                      <td key={s.key} className="num">
                        {s.values[i] == null ? '—' : ft(s.values[i]!)}
                      </td>
                    ))}
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <LineChart
          title={data.hourly ? 'Water level, past day and next two days' : 'Measured water level, past day'}
          unit="ft MLLW"
          times={times}
          series={series}
          format={ft}
          tickFormat={(v) => String(Math.round(v * 100) / 100).replace('-', '−')}
          xTicks={midnights}
          xTickFormat={(t) => fmtWeekday(t + 12 * HOUR, TZ)}
          tooltipTime={(t) => `${fmtDay(t, TZ)}, ${fmtHour(t, TZ)}`}
          hoverIndex={hover}
          onHover={setHover}
          bands={nights(station, times[0], times[times.length - 1])}
          bandLabel="Night"
          now={data.now}
          endLabels={series.length > 1}
          height={110}
        />
      )}
    </>
  );
}

function Now({ data }: { data: TideData }) {
  const next = (high: boolean) => data.turns.find((t) => t.t > data.now && t.high === high);
  const last = data.measured?.[data.measured.length - 1];
  const expected = last && data.hourly ? interpolate(data.hourly, last.t) : null;
  const diff = last && expected != null ? last.v - expected : null;
  const turnStat = (label: string, t?: TideTurn) =>
    t && (
      <div className="stat">
        <div className="stat-label">{label}</div>
        <div className="stat-value">{ft(t.v)}</div>
        <div className="stat-sub">
          {dayWord(t.t, data.now)}, {fmtTime(t.t, TZ)}
        </div>
      </div>
    );
  return (
    <div className="stat-grid wide">
      {last && (
        <div className="stat">
          <div className="stat-label">Measured</div>
          <div className="stat-value">{ft(last.v)}</div>
          <div className="stat-sub">
            {dayWord(last.t, data.now)}, {fmtTime(last.t, TZ)}
            {diff != null && (Math.abs(diff) < 0.05 ? ', as predicted' : `, ${fmt1(Math.abs(diff))} ft ${diff > 0 ? 'above' : 'below'} the prediction`)}
          </div>
        </div>
      )}
      {turnStat('Next high', next(true))}
      {turnStat('Next low', next(false))}
    </div>
  );
}

function StationTides({ stations }: { stations: NearStation[] }) {
  const [id, setId] = useState(stations[0].id);
  const st = stations.find((s) => s.id === id) ?? stations[0];
  const data = useAsync(
    async (signal): Promise<TideData> => {
      const now = Date.now();
      const start = Math.floor(now / HOUR) * HOUR - 24 * HOUR;
      const [turns, hourly, measured] = await Promise.all([
        fetchTurns(st.id, localMidnight(TZ, 0).getTime(), 72, signal),
        st.harmonic ? fetchHourly(st.id, start, 72, signal) : null,
        // A gauge that is down should not hide the predictions.
        st.measured ? fetchMeasured(st.id, start, 25, signal).catch(() => null) : null,
      ]);
      return { now, start, turns, hourly, measured };
    },
    [st.id],
  );
  const where = (s: NearStation) => (s.miles === 0 ? 'on this land' : `${fmt1(s.miles)} mi away`);
  return (
    <Section
      title="Tides"
      note="Heights are feet above mean lower low water (MLLW). Texas tides are small, and wind often moves more water than the tide: a strong north wind drains shallow bays and marsh, a south or east wind floods them. Check the measured level before you run a boat into the marsh."
    >
      {stations.length > 1 ? (
        <label className="inline-select tide-station">
          Station
          <select value={st.id} onChange={(e) => setId(e.target.value)}>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({where(s)})
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="section-note">
          NOAA station {st.name}, {where(st)}.
        </p>
      )}
      {data.status === 'loading' && <Loading what="tide predictions" />}
      {data.status === 'error' && <ErrorNote what="tide predictions" error={data.error} retry={data.reload} />}
      {data.status === 'ok' && (
        <>
          <Now data={data.data} />
          <TideChart station={st} data={data.data} />
          {data.data.turns.length ? <TurnsTable turns={data.data.turns} now={data.data.now} /> : <p className="section-note">NOAA has no predictions for this station.</p>}
          {!st.harmonic && (
            <p className="section-note">This is a subordinate station: NOAA predicts only its highs and lows, from a nearby reference station.</p>
          )}
        </>
      )}
      <a href={`https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${encodeURIComponent(st.id)}`} target="_blank" rel="noopener noreferrer">
        NOAA tide page for {st.name}
      </a>
    </Section>
  );
}

export function Tides({ land }: { land: LandFeature }) {
  const file = useAsync(() => loadTides(), []);
  if (file.status === 'loading') return null;
  if (file.status === 'error') {
    return (
      <Section title="Tides">
        <ErrorNote what="the tide stations" error={file.error} retry={file.reload} />
      </Section>
    );
  }
  const list = file.data.lands[land.properties.id];
  const stations = (list ?? []).flatMap(([id, miles]) => (file.data.stations[id] ? [{ ...file.data.stations[id], miles }] : []));
  // Inland lands have no station within 10 miles, and no tides section.
  return stations.length ? <StationTides key={land.properties.id} stations={stations} /> : null;
}
