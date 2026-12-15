import { useEffect, useState } from 'react';
import { loadDrawnHunts } from '../lib/data.ts';
import {
  applicationStatus,
  applyText,
  fmtRange,
  harvestText,
  lastYearText,
  permitText,
  successRate,
  todayInTexas,
  upcomingPeriods,
} from '../lib/drawn.ts';
import type { DrawnArea, DrawnHunt, LandFeature } from '../types.ts';
import { StatusBadge } from './StatusBadge.tsx';

const DRAWN_HOME = 'https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; season: string; areas: DrawnArea[] };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Hunt({ hunt, today }: { hunt: DrawnHunt; today: string }) {
  const app = applicationStatus(hunt, today);
  const upcoming = upcomingPeriods(hunt, today);
  const over = hunt.dates.length > 0 && upcoming.length === 0;
  const permits = permitText(hunt);
  const apply = applyText(hunt);
  const last = lastYearText(hunt);
  const rules =
    (hunt.bag?.length ?? 0) > 0 || hunt.meansAllowed || hunt.meansNotAllowed || hunt.method || hunt.baiting || hunt.restrictions || hunt.ages || hunt.notes;
  return (
    <article className="hunt">
      <header className="hunt-head">
        <h4>{hunt.title}</h4>
        <StatusBadge level={app.open ? 'good' : 'neutral'} label={app.label} />
      </header>
      <dl className="facts hunt-facts">
        {hunt.dates.length > 0 && (
          <Fact label={hunt.dates.length === 1 ? 'Hunt dates' : `Hunt dates (${hunt.dates.length} periods)`}>
            <ul className="date-list">
              {hunt.dates.map((d) => {
                const past = d[1] < today;
                return (
                  <li key={d.join()} className={past ? 'past' : undefined}>
                    {fmtRange(d)}
                    {past && <span className="muted"> (over)</span>}
                  </li>
                );
              })}
            </ul>
          </Fact>
        )}
        {permits && <Fact label={hunt.unit === 'groups' ? 'Groups' : 'Permits'}>{permits}</Fact>}
        {apply && <Fact label="To apply">{apply}</Fact>}
        {last && <Fact label="Last season">{last}</Fact>}
      </dl>
      {!app.open && !over && hunt.standby && (
        <p className="hunt-tip">Standby hunters may be taken on the first day of a hunt. Call the area to confirm before you go.</p>
      )}
      {over && <p className="hunt-tip muted">This season’s hunt dates are over.</p>}
      {rules && (
        <details className="hunt-rules">
          <summary>Bag limit and rules</summary>
          {hunt.bag && hunt.bag.length > 0 && (
            <>
              <h5>Bag limit</h5>
              <ul className="notes">
                {hunt.bag.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </>
          )}
          <dl className="facts">
            {hunt.meansAllowed && <Fact label="Only means allowed">{hunt.meansAllowed}</Fact>}
            {hunt.meansNotAllowed && <Fact label="Means not allowed">{hunt.meansNotAllowed}</Fact>}
            {hunt.method && <Fact label="Hunt method">{hunt.method}</Fact>}
            {hunt.baiting && <Fact label="Baiting">{hunt.baiting}</Fact>}
            {hunt.restrictions && <Fact label="Restrictions">{hunt.restrictions}</Fact>}
            {hunt.ages && <Fact label="Ages">{hunt.ages.join(' · ')}</Fact>}
          </dl>
          {hunt.notes && hunt.notes.length > 0 && (
            <ul className="notes">
              {hunt.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </details>
      )}
      {hunt.brochure && (
        <p className="hunt-links">
          <a href={hunt.brochure} target="_blank" rel="noopener noreferrer">
            Hunt brochure (PDF)
          </a>
        </p>
      )}
    </article>
  );
}

function History({ area }: { area: DrawnArea }) {
  if (!area.history?.length) return null;
  return (
    <div className="table-scroll">
      <table className="data-table">
        <caption>Drawn-hunt results by season at {area.name}</caption>
        <thead>
          <tr>
            <th scope="col">Season</th>
            <th scope="col" className="num">
              Hunts
            </th>
            <th scope="col" className="num">
              Hunters
            </th>
            <th scope="col" className="num">
              Took game
            </th>
            <th scope="col">Harvest</th>
          </tr>
        </thead>
        <tbody>
          {area.history.map((s) => {
            const rate = successRate(s);
            return (
              <tr key={s.season}>
                <th scope="row">{s.season}</th>
                <td className="num">{s.hunts}</td>
                <td className="num">{s.hunters.toLocaleString('en-US')}</td>
                <td className="num">{rate == null ? '—' : `${rate}%`}</td>
                <td>{harvestText(s)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Area({ area, today, showName }: { area: DrawnArea; today: string; showName: boolean }) {
  return (
    <section className="panel-section drawn-area">
      {showName && <h3>{area.name}</h3>}
      {area.notice && <p className="callout">{area.notice}</p>}
      {area.hunts.length ? (
        area.hunts.map((h) => <Hunt key={h.code} hunt={h} today={today} />)
      ) : (
        <p className="muted">TPWD lists this area but its hunts could not be read. See the TPWD area page.</p>
      )}
      <p className="hunt-links">
        <a href={area.url} target="_blank" rel="noopener noreferrer">
          Apply or see the hunts at {area.name} (TPWD)
        </a>
      </p>
      <History area={area} />
    </section>
  );
}

export function DrawnHuntsPanel({ land }: { land: LandFeature }) {
  const codes = land.properties.drawn ?? [];
  const key = codes.join(',');
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    loadDrawnHunts()
      .then((f) => {
        if (live) setState({ status: 'ready', season: f.season, areas: key.split(',').map((c) => f.areas[c]).filter(Boolean) });
      })
      .catch((err: unknown) => {
        if (live) setState({ status: 'error', message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      live = false;
    };
  }, [key]);

  if (state.status === 'loading') return <p className="tab-body muted">Loading drawn hunts…</p>;
  if (state.status === 'error') {
    return (
      <div className="tab-body">
        <p className="callout">Drawn hunts could not be loaded ({state.message}).</p>
      </div>
    );
  }
  const today = todayInTexas();
  const hunts = state.areas.flatMap((a) => a.hunts);
  const open = hunts.filter((h) => applicationStatus(h, today).open).length;
  return (
    <div className="tab-body">
      <section className="panel-section">
        <h3>TPWD drawn hunts, {state.season}</h3>
        <p>
          {hunts.length} hunt{hunts.length === 1 ? '' : 's'}
          {open > 0 ? ` · ${open} taking applications now` : ' · no applications being taken now'}. Apply online through the TPWD
          Public Hunting Drawing System, which lists each hunt’s application and permit fees. Last season’s applications per permit show
          how hard each draw was.
        </p>
        <p className="section-note">
          <a href={DRAWN_HOME} target="_blank" rel="noopener noreferrer">
            How TPWD drawn hunts work
          </a>
        </p>
      </section>
      {state.areas.map((a) => (
        <Area key={a.code} area={a} today={today} showName={state.areas.length > 1 || a.name !== land.properties.name} />
      ))}
      <p className="source-note">
        Source: TPWD Public Hunt Drawing hunt pages and harvest data. Dates, fees and permit numbers can change; check the TPWD page
        before you apply.
      </p>
    </div>
  );
}
