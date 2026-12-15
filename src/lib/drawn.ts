/** Helpers for TPWD drawn hunts: dates, application status, draw odds and harvest summaries. */
import type { DrawnHunt, HarvestSeason, Species } from '../types.ts';
import { SPECIES_LABELS } from '../types.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

/** "2026-12-01" → "Dec 1, 2026" (no time zone involved). */
export function fmtIsoDate(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** A hunt period: "Dec 1–4, 2026", "Dec 30, 2026 – Jan 2, 2027" or "Jan 9, 2027". */
export function fmtRange([start, end]: [string, string]): string {
  if (start === end) return fmtIsoDate(start);
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  if (y1 === y2 && m1 === m2) return `${MONTHS[m1 - 1]} ${d1}–${d2}, ${y1}`;
  if (y1 === y2) return `${MONTHS[m1 - 1]} ${d1} – ${MONTHS[m2 - 1]} ${d2}, ${y1}`;
  return `${fmtIsoDate(start)} – ${fmtIsoDate(end)}`;
}

/** Today's date in Texas (Central time) as YYYY-MM-DD. */
export function todayInTexas(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export interface ApplicationStatus {
  open: boolean;
  label: string;
}

/** Whether TPWD is taking applications for the hunt on `today` (YYYY-MM-DD). */
export function applicationStatus(h: DrawnHunt, today: string): ApplicationStatus {
  if (h.deadline && h.deadline >= today && !h.expired) {
    return { open: true, label: `Taking applications until ${fmtIsoDate(h.deadline)}` };
  }
  if (h.expired || (h.deadline && h.deadline < today)) {
    return { open: false, label: h.deadline ? `Applications closed ${fmtIsoDate(h.deadline)}` : 'Applications closed' };
  }
  return { open: false, label: 'Application period not listed' };
}

/** Hunt periods that have not ended yet. */
export function upcomingPeriods(h: DrawnHunt, today: string): [string, string][] {
  return h.dates.filter(([, end]) => end >= today);
}

const nf = new Intl.NumberFormat('en-US');

/** "2,980 applications for 30 permits (about 1 in 99 drawn)", from last season's numbers. */
export function lastYearText(h: DrawnHunt): string | null {
  const ly = h.lastYear;
  if (!ly) return null;
  const unit = h.unit === 'groups' ? 'group' : 'permit';
  const bits: string[] = [];
  if (ly.applications != null && ly.permits != null && ly.permits > 0) {
    const odds =
      ly.applications <= ly.permits
        ? 'every application was drawn'
        : `about 1 in ${nf.format(Math.round(ly.applications / ly.permits))} drawn`;
    bits.push(
      `${nf.format(ly.applications)} application${ly.applications === 1 ? '' : 's'} for ${nf.format(ly.permits)} ${unit}${ly.permits === 1 ? '' : 's'} (${odds})`,
    );
  } else if (ly.applications != null) {
    bits.push(`${nf.format(ly.applications)} applications`);
  }
  if (ly.success != null) bits.push(`${ly.success}% of hunters took game`);
  return bits.length ? bits.join(' · ') : null;
}

const money = (n: number) => (n === 0 ? 'free' : `$${Number.isInteger(n) ? n : n.toFixed(2)}`);

/** "30 permits · $130 per adult · free for youth" */
export function permitText(h: DrawnHunt): string | null {
  const bits: string[] = [];
  if (h.available != null) bits.push(`${nf.format(h.available)} ${h.unit === 'groups' ? 'group' : 'permit'}${h.available === 1 ? '' : 's'}`);
  if (h.feeAdult != null) bits.push(h.feeAdult === 0 ? 'free for adults' : `${money(h.feeAdult)} per adult`);
  if (h.feeYouth != null) bits.push(h.feeYouth === 0 ? 'free for youth' : `${money(h.feeYouth)} per youth`);
  return bits.length ? bits.join(' · ') : null;
}

/** "$3 application fee · 1–4 people per application · APH permit required" */
export function applyText(h: DrawnHunt): string | null {
  const bits: string[] = [];
  if (h.appFee != null) bits.push(h.appFee === 0 ? 'No application fee' : `${money(h.appFee)} application fee per adult`);
  if (h.groupSize) bits.push(h.groupSize);
  if (h.aphRequired) bits.push('adults need the APH permit to apply');
  return bits.length ? bits.join(' · ') : null;
}

/** Share of hunters who took game (0–100), or null without hunters. */
export function successRate(s: HarvestSeason): number | null {
  return s.hunters > 0 ? Math.round((100 * s.successful) / s.hunters) : null;
}

/** "Deer 98 · Feral hog 22", largest first. */
export function harvestText(s: HarvestSeason, max = 4): string {
  const rows = (Object.entries(s.harvest) as [Species, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return 'None reported';
  const shown = rows.slice(0, max).map(([sp, n]) => `${SPECIES_LABELS[sp]} ${nf.format(n)}`);
  if (rows.length > max) shown.push(`+${rows.length - max} more`);
  return shown.join(' · ');
}
