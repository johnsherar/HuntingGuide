import { useState } from 'react';
import { MAP_CLASS_LABELS, mapClass } from '../lib/colors.ts';
import { fmt0, fmtAcres, fmtMiles } from '../lib/format.ts';
import { DEMAND_LEVELS, demandStep, per1000 } from '../lib/pressure.ts';
import { formatCoord } from '../lib/geo.ts';
import type { LandFeature } from '../types.ts';
import { ACCESS_LABELS, AGENCY_LABELS, CATEGORY_SINGULAR, METHOD_LABELS, SPECIES_LABELS, type LandProps, type MeansEntry } from '../types.ts';
import { ConditionsPanel } from './ConditionsPanel.tsx';
import { DrawnHuntsPanel } from './DrawnHuntsPanel.tsx';
import { WeatherPanel } from './WeatherPanel.tsx';

export type DetailTab = 'overview' | 'drawn' | 'weather' | 'conditions';
export const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: 'overview', label: 'Rules & access' },
  { id: 'drawn', label: 'Drawn hunts' },
  { id: 'weather', label: 'Weather' },
  { id: 'conditions', label: 'Conditions' },
];

/** Tabs that apply to a land (Drawn hunts only where TPWD holds them). */
export function tabsFor(land: LandFeature) {
  return DETAIL_TABS.filter((t) => t.id !== 'drawn' || (land.properties.drawn?.length ?? 0) > 0);
}

interface Props {
  land: LandFeature;
  tab: DetailTab;
  onTab: (t: DetailTab) => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onZoom: () => void;
  nearby: { land: LandFeature; distance: number }[];
  /** Miles from the chosen location, when one is set. */
  distance: number | null;
  originLabel: string | null;
}

/** The land's map color: its access class, or its pressure level when the map is colored by pressure. */
export function ClassSwatch({ land, byPressure = false }: { land: LandFeature; byPressure?: boolean }) {
  const p = land.properties;
  const cls = mapClass(p);
  const name = byPressure && cls !== 'closed' ? (p.pressureLevel ? `pr-${p.pressureLevel}` : 'cls-unknown') : `cls-${cls}`;
  return <span className={`swatch ${name}`} aria-hidden="true" />;
}

const BASIS_LABELS: Record<MeansEntry['basis'], string> = {
  area: 'Area rules',
  drawn: 'Drawn hunts',
  state: 'Texas law',
};

function MeansTable({ means }: { means: MeansEntry[] }) {
  const assumed = means.some((e) => e.basis === 'state');
  return (
    <>
      <table className="means-table">
        <thead>
          <tr>
            <th scope="col">Game</th>
            <th scope="col">Methods</th>
            <th scope="col">From</th>
          </tr>
        </thead>
        <tbody>
          {means.map((e) => (
            <tr key={e.sp}>
              <th scope="row">{SPECIES_LABELS[e.sp]}</th>
              <td>{e.m.map((m) => METHOD_LABELS[m]).join(', ')}</td>
              <td className="muted">{BASIS_LABELS[e.basis]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small-note">
        Read from the area rules and drawn-hunt listings.{' '}
        {assumed && 'Rows marked “Texas law” have no area rule on file, so statewide means and methods are shown. '}
        The area’s own rules and seasons always apply.
      </p>
    </>
  );
}

/** Rounded for prose: 2,693,000 → "2.7 million", 51,900 → "51,900". */
function roughly(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} million` : fmt0(n);
}

function PressureSection({ p }: { p: LandProps }) {
  const pr = p.pressure;
  const drawOnly = p.status === 'limited' && (p.drawn?.length ?? 0) > 0;
  if (!pr && !drawOnly) return null;
  const d = pr?.demand;
  const v = pr?.visits;
  const dr = pr?.drawn;
  const step = d ? demandStep(d.rank) : 0;
  return (
    <section className="panel-section">
      <h3>Hunting pressure</h3>
      {d && (
        <>
          <div className="pressure-level">
            <span className="meter" role="img" aria-label={`Level ${step} of 5`}>
              {[1, 2, 3, 4, 5].map((i) => (
                <span key={i} className={i <= step ? 'on' : ''} />
              ))}
            </span>
            <strong>{DEMAND_LEVELS[step - 1]} local demand</strong>
          </div>
          <p>
            About {roughly(d.people)} people live within 60 miles, and there are about {fmt0(d.acres)} acres of public hunting land open
            without a draw in that radius: {d.perAcre < 1 ? 'less than 1 person' : `${fmt0(Math.round(d.perAcre))} people`} per acre.{' '}
            {d.rank >= 50
              ? `More people per acre than ${d.rank}% of the places on this map.`
              : `Fewer people per acre than ${100 - d.rank}% of the places on this map.`}
          </p>
        </>
      )}
      {drawOnly && !d && <p>Hunting here is by drawn hunt only, so TPWD sets the number of hunters.</p>}
      {v && v.scope === 'unit' && (
        <p>
          <strong>Reported:</strong> {fmt0(v.count)} hunting visits in {v.year} on {fmt0(v.acres)} acres, about {fmt0(per1000(v.count, v.acres))} per
          1,000 acres a year.
        </p>
      )}
      {v && v.scope === 'usfs-texas' && (
        <p>
          <strong>Reported:</strong> {fmt0(v.count)} hunting visits in {v.year} across all the National Forests & Grasslands in Texas
          ({fmt0(v.acres)} acres), about {fmt0(per1000(v.count, v.acres))} per 1,000 acres a year. The Forest Service does not split this by
          forest.
        </p>
      )}
      {dr && (
        <p>
          <strong>Drawn hunts, {dr.season}:</strong> {fmt0(dr.hunters)} hunters over {fmt0(dr.hunts)} hunt {dr.hunts === 1 ? 'period' : 'periods'}, about{' '}
          {fmt0(Math.max(1, Math.round(dr.hunters / dr.hunts)))} per hunt
          {dr.acres ? `, or one hunter per ${fmt0(Math.round(dr.acres / Math.max(1, dr.hunters / dr.hunts) / 10) * 10)} acres during a hunt` : ''}.
        </p>
      )}
      <p className="muted small-note">
        Local demand counts residents (2020 census), not hunters, and uses straight-line distance. Reported visits are agency estimates
        from the {v?.year ?? 'FY 2024'} interagency visitation report; Corps lakes and most TPWD units have none. Opening weekends and
        holidays are the busiest days almost everywhere.
      </p>
    </section>
  );
}

function Overview({ land, nearby, distance, originLabel, onSelect }: Pick<Props, 'land' | 'nearby' | 'distance' | 'originLabel' | 'onSelect'>) {
  const p = land.properties;
  const [lon, lat] = p.center;
  return (
    <div className="tab-body">
      {p.locationWithheld ? (
        <p className="callout">
          The exact hunt location is given only to drawn hunters, so this point marks the general area, not the land itself.
        </p>
      ) : (
        p.approximate && (
          <p className="callout">
            No public boundary was available, so this land is shown as a point near its entrance or headquarters. Get the hunting map
            from the agency before you go.
          </p>
        )
      )}
      <section className="panel-section">
        <h3>What you need</h3>
        <p>{p.permitSummary}</p>
        <ul className="tag-list" aria-label="Access">
          {p.access.map((a) => (
            <li key={a} className="tag">
              {ACCESS_LABELS[a]}
            </li>
          ))}
        </ul>
        {p.osr && (
          <p>
            <strong>On-site registration:</strong> {p.osr}
          </p>
        )}
      </section>

      <section className="panel-section">
        <h3>Game</h3>
        {p.species.length ? (
          <ul className="tag-list" aria-label="Game">
            {p.species.map((s) => (
              <li key={s} className="tag">
                {SPECIES_LABELS[s]}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No species list is published for this land. Check with the agency.</p>
        )}
        {p.speciesSource && <p className="section-note">Source: {p.speciesSource}</p>}
      </section>

      {p.legalGame && p.legalGame.length > 0 && (
        <section className="panel-section">
          <h3>Seasons and legal game</h3>
          <dl className="legal-game">
            {p.legalGame.map((g, i) => (
              <div key={i} className="legal-row">
                <dt>{g.label}</dt>
                <dd>{g.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {(p.weapons || (p.means && p.means.length > 0)) && (
        <section className="panel-section">
          <h3>Weapons and methods</h3>
          {p.means && p.means.length > 0 && <MeansTable means={p.means} />}
          {p.weapons && <p>{p.weapons}</p>}
        </section>
      )}

      <PressureSection p={p} />

      {p.notes && p.notes.length > 0 && (
        <section className="panel-section">
          <h3>Good to know</h3>
          <ul className="notes">
            {p.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel-section">
        <h3>Details</h3>
        <dl className="facts">
          <div>
            <dt>Size</dt>
            <dd>{fmtAcres(p.acres)}</dd>
          </div>
          {p.unit && (
            <div>
              <dt>TPWD unit</dt>
              <dd>{p.unit}</dd>
            </div>
          )}
          <div>
            <dt>{p.counties.length === 1 ? 'County' : 'Counties'}</dt>
            <dd>{p.counties.join(', ') || '—'}</dd>
          </div>
          {p.ecoregions && p.ecoregions.length > 0 && (
            <div>
              <dt>Ecoregion</dt>
              <dd>{p.ecoregions.join(', ')}</dd>
            </div>
          )}
          <div>
            <dt>Managed by</dt>
            <dd>{p.agencies.map((a) => AGENCY_LABELS[a]).join(', ')}</dd>
          </div>
          {p.phone && (
            <div>
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{p.phone}</a>
              </dd>
            </div>
          )}
          {distance != null && originLabel && (
            <div>
              <dt>From {originLabel}</dt>
              <dd>{distance === 0 ? 'You are inside the boundary' : `${fmtMiles(distance)} to the boundary`}</dd>
            </div>
          )}
          <div>
            <dt>{p.locationWithheld ? 'General area' : 'Center'}</dt>
            <dd>
              {formatCoord(p.center)}
              {!p.locationWithheld && (
                <>
                  {' '}
                  <a href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`} target="_blank" rel="noopener noreferrer">
                    Directions
                  </a>
                </>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {p.links.length > 0 && (
        <section className="panel-section">
          <h3>Official information</h3>
          <ul className="link-list">
            {p.links.map((l) => (
              <li key={l.url}>
                <a href={l.url} target="_blank" rel="noopener noreferrer">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {nearby.length > 0 && (
        <section className="panel-section">
          <h3>Other public land within 30 miles</h3>
          <ul className="nearby-list">
            {nearby.map(({ land: n, distance: d }) => (
              <li key={n.properties.id}>
                <button type="button" className="nearby-item" onClick={() => onSelect(n.properties.id)}>
                  <ClassSwatch land={n} />
                  <span className="nearby-name">{n.properties.name}</span>
                  <span className="muted">{d === 0 ? 'touching' : fmtMiles(d)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="source-note">
        Boundary: {p.source}. Rules are summarized from the agency sources linked above for the 2026–27 season and can change. Always
        check the current regulations and the unit map before you hunt.
      </p>
    </div>
  );
}

export function LandDetail(props: Props) {
  const { land, onTab, onClose, onZoom } = props;
  const p = land.properties;
  const tabs = tabsFor(land);
  const tab = tabs.some((t) => t.id === props.tab) ? props.tab : 'overview';
  const cls = mapClass(p);
  const [copied, setCopied] = useState(false);
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard can be blocked; the URL bar has the same link */
    }
  };
  return (
    <article className="detail" aria-labelledby="detail-title">
      <header className="detail-head">
        <button type="button" className="back-button" onClick={onClose}>
          <span aria-hidden="true">←</span> All places
        </button>
        <h2 id="detail-title">{p.name}</h2>
        <p className="detail-sub">
          {CATEGORY_SINGULAR[p.category]} · {p.manager}
        </p>
        <div className="detail-badges">
          <span className="class-badge">
            <ClassSwatch land={land} />
            {MAP_CLASS_LABELS[cls]}
          </span>
        </div>
        <div className="detail-actions">
          <button type="button" className="button" onClick={onZoom}>
            Zoom to
          </button>
          {!p.locationWithheld && (
            <a
              className="button"
              href={`https://www.google.com/maps/dir/?api=1&destination=${p.center[1]},${p.center[0]}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Directions
            </a>
          )}
          <button type="button" className="button" onClick={share}>
            {copied ? 'Link copied' : 'Copy link'}
          </button>
        </div>
        <div className="tabs" role="tablist" aria-label="Land details">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              className="tab"
              onClick={() => onTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <div className="detail-body" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && <Overview {...props} />}
        {tab === 'drawn' && <DrawnHuntsPanel land={land} />}
        {tab === 'weather' && <WeatherPanel land={land} />}
        {tab === 'conditions' && <ConditionsPanel land={land} />}
      </div>
    </article>
  );
}
