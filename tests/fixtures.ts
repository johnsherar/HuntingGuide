import type { LandFeature, LandGeometry, LandProps } from '../src/types.ts';

/** Closed square ring centred on (cx, cy) with half-width r degrees. */
export function square(cx: number, cy: number, r: number): [number, number][] {
  return [
    [cx - r, cy - r],
    [cx + r, cy - r],
    [cx + r, cy + r],
    [cx - r, cy + r],
    [cx - r, cy - r],
  ];
}

function bboxOf(geom: LandGeometry): [number, number, number, number] {
  const pts: number[][] =
    geom.type === 'Point' ? [geom.coordinates] : geom.type === 'Polygon' ? geom.coordinates.flat() : geom.coordinates.flat(2);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** A land feature with sensible defaults; a 0.1° square around `center` unless a geometry is given. */
export function land(props: Partial<LandProps> & { id: string }, geometry?: LandGeometry): LandFeature {
  const center = props.center ?? [-97, 31];
  const geom: LandGeometry = geometry ?? { type: 'Polygon', coordinates: [square(center[0], center[1], 0.1)] };
  return {
    type: 'Feature',
    geometry: geom,
    properties: {
      name: props.id,
      category: 'wma',
      agencies: ['TPWD'],
      manager: 'Texas Parks and Wildlife Department',
      status: 'open',
      access: ['aph'],
      permitSummary: '',
      species: [],
      counties: [],
      links: [],
      source: 'test',
      bbox: bboxOf(geom),
      ...props,
      center,
    },
  };
}
