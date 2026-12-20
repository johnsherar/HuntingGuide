import { MAP_CLASS_SHORT, mapClass } from '../lib/colors.ts';
import type { Result, SortKey } from '../lib/filters.ts';
import { demandLabel } from '../lib/pressure.ts';
import { fmtAcres, fmtMiles } from '../lib/format.ts';
import { SPECIES_LABELS, type LandFeature } from '../types.ts';
import { ClassSwatch } from './LandDetail.tsx';

const CATEGORY_SINGULAR: Record<string, string> = {
  wma: 'WMA',
  phl: 'Public hunting land',
  dove: 'Dove lease',
  'state-park': 'State park',
  corps: 'Corps lake',
  forest: 'National forest',
  refuge: 'Wildlife refuge',
  nps: 'National Park Service',
  blm: 'BLM',
  military: 'Military base',
};

function categoryWord(land: LandFeature): string {
  const p = land.properties;
  if (p.category === 'forest' && /grassland/i.test(p.name)) return 'National grassland';
  return CATEGORY_SINGULAR[p.category];
}

function speciesLine(land: LandFeature): string {
  const s = land.properties.species;
  if (!s.length) return '';
  const names = s.slice(0, 4).map((k) => SPECIES_LABELS[k].replace(/ &.*$/, '').replace('Feral hog', 'Hog'));
  return names.join(', ') + (s.length > 4 ? ` +${s.length - 4}` : '');
}

interface Props {
  results: Result[];
  total: number;
  selectedId: string | null;
  sort: SortKey;
  hasOrigin: boolean;
  /** The map is colored by hunting pressure, so the swatches and rows follow it. */
  byPressure: boolean;
  onSort: (s: SortKey) => void;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  onZoomAll: () => void;
}

export function ResultsList({ results, total, selectedId, sort, hasOrigin, byPressure, onSort, onSelect, onHover, onZoomAll }: Props) {
  return (
    <section className="results" aria-label="Matching places">
      <div className="results-head">
        <p className="results-count" role="status">
          <strong>{results.length}</strong> of {total} places
        </p>
        <label className="inline-select">
          Sort
          <select value={sort} onChange={(e) => onSort(e.target.value as SortKey)}>
            <option value="default">{hasOrigin ? 'Nearest' : 'Type'}</option>
            <option value="name">Name</option>
            <option value="acres">Largest</option>
            <option value="pressure">Least pressure</option>
          </select>
        </label>
        <button type="button" className="link-button" onClick={onZoomAll} disabled={!results.length}>
          Fit map
        </button>
      </div>
      {results.length === 0 ? (
        <p className="empty">No places match these filters. Try removing a filter or widening the distance.</p>
      ) : (
        <ul className="result-list">
          {results.map(({ land, distance }) => {
            const p = land.properties;
            const cls = mapClass(p);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={`result${selectedId === p.id ? ' is-selected' : ''}`}
                  data-id={p.id}
                  onClick={() => onSelect(p.id)}
                  onPointerEnter={() => onHover(p.id)}
                  onPointerLeave={() => onHover(null)}
                  onFocus={() => onHover(p.id)}
                  onBlur={() => onHover(null)}
                >
                  <ClassSwatch land={land} byPressure={byPressure} />
                  <span className="result-main">
                    <span className="result-name">{p.name}</span>
                    <span className="result-meta">
                      {categoryWord(land)} · {p.counties.slice(0, 2).join(', ')}
                      {p.counties.length > 2 ? ` +${p.counties.length - 2}` : ''} · {fmtAcres(p.acres)}
                    </span>
                    <span className="result-meta">
                      <span className="result-class">{MAP_CLASS_SHORT[cls]}</span>
                      {(sort === 'pressure' || byPressure) && demandLabel(p) ? <> · {demandLabel(p)}</> : speciesLine(land) && <> · {speciesLine(land)}</>}
                    </span>
                  </span>
                  {distance != null && <span className="result-distance">{distance === 0 ? 'Here' : fmtMiles(distance)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
