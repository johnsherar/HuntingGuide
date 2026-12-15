import { useMemo, useState } from 'react';
import { dayAstro, localMidnight, type DayAstro } from '../lib/astro.ts';
import { DROUGHT_COLORS, DROUGHT_LABELS } from '../lib/colors.ts';
import { loadBoatRamps, loadCwd, loadReservoirs, loadTaxa } from '../lib/data.ts';
import { fmt0, fmt1, fmtDateTime, fmtFullDate, fmtMiles, fmtTime, fmtWeekday, plural, tzAbbrev } from '../lib/format.ts';
import { texasTimeZone, type LngLat } from '../lib/geo.ts';
import { useAsync } from '../lib/hooks.ts';
import { fetchDrought, fetchGauges, fetchSightings, nearbyPoints, type Nearby as NearbyPoint } from '../lib/live.ts';
import { isoDate } from '../lib/weather.ts';
import type { LandFeature, Species } from '../types.ts';
import { SPECIES_LABELS } from '../types.ts';
import { BarList } from './charts/BarList.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { ErrorNote, Loading, Section, TableToggle } from './WeatherPanel.tsx';

const RATING_WORDS = ['Slow', 'Fair', 'Good', 'Very good', 'Excellent'];

function Rating({ value }: { value: number }) {
  return (
    <span className="rating" aria-label={`${RATING_WORDS[value]} (${value} of 4)`} title={RATING_WORDS[value]}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`rating-dot${i <= value ? ' on' : ''}`} aria-hidden="true" />
      ))}
    </span>
  );
}

/** "3:26–5:26 AM", or "11:52 PM–12:52 AM" when the range crosses noon or midnight. */
function timeRange(a: Date, b: Date, tz: string): string {
  const s = fmtTime(a, tz);
  const e = fmtTime(b, tz);
  const sp = s.slice(-2);
  return sp === e.slice(-2) ? `${s.slice(0, -3)}–${e}` : `${s}–${e}`;
}

function periods(day: DayAstro, kind: 'major' | 'minor', tz: string): string {
  const list = day.solunar.filter((p) => p.kind === kind);
  return list.length ? list.map((p) => timeRange(p.start, p.end, tz)).join(', ') : 'none';
}

function SunMoon({ pt }: { pt: LngLat }) {
  const tz = texasTimeZone(pt);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => dayAstro(localMidnight(tz, i), pt)), [tz, pt]);
  const today = days[0];
  const zone = tzAbbrev(tz, today.sunrise);
  return (
    <Section
      title="Shooting hours, sun and moon"
      note={`Times are ${zone}. Texas legal hours for most game run from 30 minutes before sunrise to 30 minutes after sunset; migratory game birds end at sunset, and some units end waterfowl hunting at noon.`}
    >
      <div className="stat-grid wide">
        <div className="stat">
          <div className="stat-label">Legal shooting today</div>
          <div className="stat-value">
            {fmtTime(today.shootStart, tz)} – {fmtTime(today.shootEnd, tz)}
          </div>
          <div className="stat-sub">Migratory birds end at {fmtTime(today.migratoryEnd, tz)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Sunrise / sunset</div>
          <div className="stat-value">
            {fmtTime(today.sunrise, tz)} / {fmtTime(today.sunset, tz)}
          </div>
          <div className="stat-sub">
            First light {fmtTime(today.civilDawn, tz)}, last light {fmtTime(today.civilDusk, tz)}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Moon</div>
          <div className="stat-value">{today.moonPhaseName}</div>
          <div className="stat-sub">
            {fmt0(today.moonIllumination * 100)}% lit
            {today.moonrise ? ` · rises ${fmtTime(today.moonrise, tz)}` : ''}
            {today.moonset ? ` · sets ${fmtTime(today.moonset, tz)}` : ''}
          </div>
        </div>
      </div>
      <ol className="day-list" aria-label="Next 7 days">
        {days.map((d) => (
          <li key={d.date.getTime()} className="day-row">
            <div className="day-head">
              <strong>{fmtWeekday(d.date.getTime() + 12 * 3600_000, tz)}</strong>
              <span className="muted">
                {fmtTime(d.shootStart, tz)}–{fmtTime(d.shootEnd, tz)} · {d.moonPhaseName.toLowerCase()}
              </span>
              <Rating value={d.rating} />
            </div>
            <div className="day-periods">
              <span className="period-kind">Major</span> {periods(d, 'major', tz)}
            </div>
            <div className="day-periods">
              <span className="period-kind">Minor</span> {periods(d, 'minor', tz)}
            </div>
          </li>
        ))}
      </ol>
      <p className="section-note">
        Solunar periods are the traditional activity forecast: major periods (about 2 hours) center on the moon passing overhead or
        underfoot, minor periods (about 1 hour) on moonrise and moonset. The rating counts periods that overlap dawn or dusk, plus a
        point near a new or full moon. Treat it as folklore with a following, not a guarantee.
      </p>
    </Section>
  );
}

function Water({ land }: { land: LandFeature }) {
  const p = land.properties;
  const gauges = useAsync((signal) => fetchGauges(land, signal), [p.id]);
  const reservoirs = useAsync(() => loadReservoirs(), []);
  const res = p.reservoir && reservoirs.status === 'ok' ? reservoirs.data[p.reservoir] : undefined;
  return (
    <Section title="Water" note="Lake levels change access to flats and boat ramps; river flow tells you whether a creek crossing or bottomland is passable.">
      {res && (
        <div className="reservoir">
          <div className="reservoir-head">
            <strong>{res.name}</strong>
            <a href={`https://www.waterdatafortexas.org/reservoirs/individual/${res.slug}`} target="_blank" rel="noopener noreferrer">
              Lake details
            </a>
          </div>
          <div className="stat-grid">
            {res.percentFull != null && (
              <div className="stat">
                <div className="stat-label">Conservation storage</div>
                <div className="stat-value">{fmt1(res.percentFull)}% full</div>
                {res.percentChange30d != null && (
                  <div className="stat-sub">
                    {res.percentChange30d >= 0 ? '+' : '−'}
                    {fmt1(Math.abs(res.percentChange30d))} points in 30 days
                  </div>
                )}
              </div>
            )}
            {res.level != null && (
              <div className="stat">
                <div className="stat-label">Water level</div>
                <div className="stat-value">{fmt1(res.level)} ft</div>
                {res.conservationPool != null && (
                  <div className="stat-sub">
                    {res.level >= res.conservationPool ? '+' : '−'}
                    {fmt1(Math.abs(res.level - res.conservationPool))} ft vs. normal pool ({fmt1(res.conservationPool)} ft)
                  </div>
                )}
              </div>
            )}
          </div>
          {res.timestamp && <p className="section-note">Texas Water Development Board, as of {res.timestamp} (snapshot when this site’s data was built).</p>}
        </div>
      )}
      {gauges.status === 'loading' && <Loading what="stream gauges" />}
      {gauges.status === 'error' && <ErrorNote what="USGS stream gauges" error={gauges.error} retry={gauges.reload} />}
      {gauges.status === 'ok' &&
        (gauges.data.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">USGS gauge</th>
                  <th scope="col" className="num">
                    Flow
                  </th>
                  <th scope="col" className="num">
                    Height
                  </th>
                  <th scope="col" className="num">
                    Distance
                  </th>
                </tr>
              </thead>
              <tbody>
                {gauges.data.map((g) => (
                  <tr key={g.id}>
                    <th scope="row">
                      <a href={g.url} target="_blank" rel="noopener noreferrer">
                        {g.name}
                      </a>
                      <div className="cell-sub">{fmtDateTime(Date.parse((g.flow ?? g.stage)!.time), texasTimeZone(g.lngLat))}</div>
                    </th>
                    <td className="num">{g.flow ? `${fmt0(g.flow.value)} cfs` : '—'}</td>
                    <td className="num">{g.stage ? `${fmt1(g.stage.value)} ft` : '—'}</td>
                    <td className="num">{g.distance === 0 ? 'Inside' : fmtMiles(g.distance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="section-note">No reporting USGS stream gauges within 10 miles.</p>
        ))}
    </Section>
  );
}

function Drought({ pt }: { pt: LngLat }) {
  const d = useAsync((signal) => fetchDrought(pt, signal), [pt[0], pt[1]]);
  return (
    <Section title="Drought">
      {d.status === 'loading' && <Loading what="the drought map" />}
      {d.status === 'error' && <ErrorNote what="the drought map" error={d.error} retry={d.reload} />}
      {d.status === 'ok' && (
        <div className="drought">
          <span className="drought-swatch" style={{ background: d.data.dm == null ? 'transparent' : DROUGHT_COLORS[d.data.dm] }} aria-hidden="true" />
          <div>
            <strong>{d.data.dm == null ? 'Not in drought' : DROUGHT_LABELS[d.data.dm]}</strong>
            <div className="section-note">
              U.S. Drought Monitor{d.data.date ? `, week of ${fmtFullDate(d.data.date, 'UTC')}` : ''}. Dry years concentrate game near water and
              green food; check county burn bans before a campfire.{' '}
              <a href="https://droughtmonitor.unl.edu/CurrentMap/StateDroughtMonitor.aspx?TX" target="_blank" rel="noopener noreferrer">
                Texas map
              </a>
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

type Period = '30d' | '1y';

function Sightings({ land }: { land: LandFeature }) {
  const p = land.properties;
  const [period, setPeriod] = useState<Period>('1y');
  const [table, setTable] = useState(false);
  const pt = p.center;
  const since = isoDate(Date.now() - (period === '30d' ? 30 : 365) * 86400_000, 'America/Chicago');
  const data = useAsync(
    async (signal) => {
      const taxa = await loadTaxa();
      const groups = (p.species.length ? p.species : (Object.keys(taxa) as Species[])).filter((s) => taxa[s]?.length);
      const refs = groups.flatMap((g) => taxa[g]);
      if (!refs.length) return null;
      const result = await fetchSightings(pt, refs, since, 16, signal);
      const byGroup = new Map<Species, number>();
      for (const sp of result.species) {
        const group = groups.find((g) => taxa[g].some((t) => sp.ancestorIds.includes(t.id) || sp.taxonId === t.id));
        if (group) byGroup.set(group, (byGroup.get(group) ?? 0) + sp.count);
      }
      return { ...result, byGroup: [...byGroup.entries()].sort((a, b) => b[1] - a[1]) };
    },
    [p.id, since],
  );
  return (
    <Section
      title="Wildlife sightings"
      note="Game species reported to iNaturalist within 10 miles. Sightings show presence, not abundance, and cluster where people walk and birders go."
      actions={data.status === 'ok' && data.data?.byGroup.length ? <TableToggle table={table} onChange={setTable} /> : undefined}
    >
      <div className="segmented" role="group" aria-label="Time period">
        {(['30d', '1y'] as Period[]).map((k) => (
          <button key={k} type="button" aria-pressed={period === k} onClick={() => setPeriod(k)}>
            {k === '30d' ? 'Last 30 days' : 'Last 12 months'}
          </button>
        ))}
      </div>
      {data.status === 'loading' && <Loading what="iNaturalist sightings" />}
      {data.status === 'error' && <ErrorNote what="iNaturalist sightings" error={data.error} retry={data.reload} />}
      {data.status === 'ok' && data.data && (
        <>
          {data.data.byGroup.length ? (
            table ? (
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Species</th>
                    <th scope="col" className="num">
                      Observations
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.species.map((s) => (
                    <tr key={s.taxonId}>
                      <th scope="row">
                        {s.common}
                        <div className="cell-sub">
                          <i>{s.name}</i>
                        </div>
                      </th>
                      <td className="num">{fmt0(s.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <>
                <BarList
                  title="Observations by game group"
                  unit="observations"
                  format={fmt0}
                  items={data.data.byGroup.map(([g, n]) => ({ key: g, label: SPECIES_LABELS[g], value: n }))}
                />
                <p className="section-note">
                  Most reported:{' '}
                  {data.data.species
                    .slice(0, 6)
                    .map((s) => `${s.common} (${fmt0(s.count)})`)
                    .join(', ')}
                  .
                </p>
              </>
            )
          ) : (
            <p className="section-note">No game sightings reported nearby in this period.</p>
          )}
          <a href={data.data.url} target="_blank" rel="noopener noreferrer">
            See the observations on iNaturalist
          </a>
        </>
      )}
    </Section>
  );
}

type RampPoint = NearbyPoint<{ name: string; water: string }>;
interface RampGroup {
  name: string;
  water: string;
  count: number;
  nearest: RampPoint;
}

const WATER_WORD = /\b(lakes?|river|creek|bayou|reservoir|bay|pond|lagoon|canal|channel|harbor|pass)\b/i;

/** "Lake Somerville" and "Somerville Lake" are the same water body in TPWD's list. */
const waterKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(lake|reservoir)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Ramps carry only the water body's name, so list water bodies (nearest first) with a ramp count. */
function groupRamps(ramps: RampPoint[]): RampGroup[] {
  const groups = new Map<string, RampGroup>();
  for (const r of ramps) {
    const name = r.props.name?.trim() || 'Unnamed water';
    // Show the water type only when the name does not already say it ("Guadalupe · river").
    const water = WATER_WORD.test(name) ? '' : (r.props.water || '').split('/')[0].toLowerCase();
    const key = waterKey(name) || name;
    const g = groups.get(key);
    if (g) g.count += 1;
    else groups.set(key, { name, water, count: 1, nearest: r });
  }
  return [...groups.values()];
}

function Nearby({ land }: { land: LandFeature }) {
  const data = useAsync(async () => {
    const [ramps, cwd] = await Promise.all([loadBoatRamps(), loadCwd()]);
    return { ramps: groupRamps(nearbyPoints(ramps, land, 10)), cwd: nearbyPoints(cwd, land, 25) };
  }, [land.properties.id]);
  if (data.status === 'loading') return <Loading what="nearby features" />;
  if (data.status === 'error') return <ErrorNote what="nearby features" error={data.error} retry={data.reload} />;
  const { ramps, cwd } = data.data;
  const latest = cwd.reduce((m, c) => Math.max(m, c.props.year), 0);
  const species = [...new Set(cwd.map((c) => c.props.species))];
  return (
    <>
      <Section title="Chronic wasting disease">
        {cwd.length ? (
          <>
            <StatusBadge
              level={cwd.some((c) => c.distance <= 10) ? 'serious' : 'warning'}
              label={`${plural(cwd.length, 'detection')} within 25 miles`}
            />
            <p className="section-note">
              {species.join(', ')}; most recent in the {latest}–{String(latest + 1).slice(2)} season, closest {fmtMiles(cwd[0].distance)} away (
              {cwd[0].props.county} County, {cwd[0].props.source.toLowerCase()}). CWD zones carry mandatory check and carcass-movement rules.{' '}
              <a href="https://tpwd.texas.gov/huntwild/wild/diseases/cwd/" target="_blank" rel="noopener noreferrer">
                TPWD CWD rules
              </a>
            </p>
          </>
        ) : (
          <p className="section-note">
            No CWD detections recorded within 25 miles.{' '}
            <a href="https://tpwd.texas.gov/huntwild/wild/diseases/cwd/" target="_blank" rel="noopener noreferrer">
              TPWD CWD zones
            </a>
          </p>
        )}
      </Section>
      <Section title="Boat ramps" note="TPWD-listed ramps within 10 miles, grouped by water body. Each link gives directions to the closest ramp.">
        {ramps.length ? (
          <>
            <ul className="plain-list">
              {ramps.slice(0, 6).map((g) => (
                <li key={g.name}>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${g.nearest.lngLat[1]},${g.nearest.lngLat[0]}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {g.name}
                  </a>{' '}
                  <span className="muted">
                    {g.water && `${g.water} · `}
                    {plural(g.count, 'ramp')} · {g.nearest.distance === 0 ? 'nearest inside this land' : `nearest ${fmtMiles(g.nearest.distance)}`}
                  </span>
                </li>
              ))}
            </ul>
            {ramps.length > 6 && <p className="section-note">Plus {plural(ramps.length - 6, 'more water body', 'more water bodies')} with ramps.</p>}
          </>
        ) : (
          <p className="section-note">No TPWD-listed boat ramps within 10 miles.</p>
        )}
      </Section>
    </>
  );
}

export function ConditionsPanel({ land }: { land: LandFeature }) {
  const pt = land.properties.center;
  return (
    <div className="tab-body">
      <SunMoon pt={pt} />
      <Water land={land} />
      <Drought pt={pt} />
      <Sightings land={land} />
      <Nearby land={land} />
      <p className="source-note">
        Gauges: <a href="https://waterdata.usgs.gov/" target="_blank" rel="noopener noreferrer">USGS Water Data</a>. Lakes:{' '}
        <a href="https://www.waterdatafortexas.org/reservoirs/statewide" target="_blank" rel="noopener noreferrer">Water Data for Texas</a>. Drought:{' '}
        <a href="https://droughtmonitor.unl.edu/" target="_blank" rel="noopener noreferrer">U.S. Drought Monitor</a>. Sightings:{' '}
        <a href="https://www.inaturalist.org/" target="_blank" rel="noopener noreferrer">iNaturalist</a>. Boat ramps and CWD: TPWD. Sun and moon are
        computed on your device.
      </p>
    </div>
  );
}
