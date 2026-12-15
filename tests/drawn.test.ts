import { describe, expect, it } from 'vitest';
import {
  applicationStatus,
  applyText,
  fmtIsoDate,
  fmtRange,
  harvestText,
  lastYearText,
  permitText,
  successRate,
  todayInTexas,
  upcomingPeriods,
} from '../src/lib/drawn.ts';
import type { DrawnHunt } from '../src/types.ts';

const hunt = (h: Partial<DrawnHunt>): DrawnHunt => ({ code: 'ADE', title: 'Archery Deer', dates: [], ...h });

describe('dates', () => {
  it('formats dates and hunt periods without time zone shifts', () => {
    expect(fmtIsoDate('2026-12-01')).toBe('Dec 1, 2026');
    expect(fmtRange(['2026-12-01', '2026-12-04'])).toBe('Dec 1–4, 2026');
    expect(fmtRange(['2026-11-28', '2026-12-02'])).toBe('Nov 28 – Dec 2, 2026');
    expect(fmtRange(['2026-12-30', '2027-01-02'])).toBe('Dec 30, 2026 – Jan 2, 2027');
    expect(fmtRange(['2027-01-09', '2027-01-09'])).toBe('Jan 9, 2027');
  });

  it("uses Texas time for today's date", () => {
    // 03:00 UTC on Dec 16 is still Dec 15 in Central time.
    expect(todayInTexas(new Date('2026-12-16T03:00:00Z'))).toBe('2026-12-15');
    expect(todayInTexas(new Date('2026-12-16T07:00:00Z'))).toBe('2026-12-16');
  });

  it('lists the periods that have not ended', () => {
    const h = hunt({
      dates: [
        ['2026-12-01', '2026-12-04'],
        ['2026-12-14', '2026-12-17'],
        ['2027-01-05', '2027-01-08'],
      ],
    });
    expect(upcomingPeriods(h, '2026-12-15')).toEqual([
      ['2026-12-14', '2026-12-17'],
      ['2027-01-05', '2027-01-08'],
    ]);
  });
});

describe('applicationStatus', () => {
  it('is open until the deadline', () => {
    expect(applicationStatus(hunt({ deadline: '2027-01-15' }), '2026-12-15')).toEqual({
      open: true,
      label: 'Taking applications until Jan 15, 2027',
    });
    expect(applicationStatus(hunt({ deadline: '2026-12-15' }), '2026-12-15').open).toBe(true);
  });

  it('is closed after the deadline or when TPWD marked it expired', () => {
    expect(applicationStatus(hunt({ deadline: '2026-08-15' }), '2026-12-15')).toEqual({
      open: false,
      label: 'Applications closed Aug 15, 2026',
    });
    expect(applicationStatus(hunt({ deadline: '2027-01-15', expired: true }), '2026-12-15').open).toBe(false);
    expect(applicationStatus(hunt({ expired: true }), '2026-12-15').label).toBe('Applications closed');
    expect(applicationStatus(hunt({}), '2026-12-15')).toEqual({ open: false, label: 'Application period not listed' });
  });
});

describe('hunt summaries', () => {
  it('describes last season and the draw odds', () => {
    expect(lastYearText(hunt({ unit: 'permits', lastYear: { applications: 2980, permits: 30, success: 28 } }))).toBe(
      '2,980 applications for 30 permits (about 1 in 99 drawn) · 28% of hunters took game',
    );
    expect(lastYearText(hunt({ unit: 'groups', lastYear: { applications: 2, permits: 3 } }))).toBe(
      '2 applications for 3 groups (every application was drawn)',
    );
    expect(lastYearText(hunt({ lastYear: { applications: 1, permits: 1 } }))).toBe('1 application for 1 permit (every application was drawn)');
    expect(lastYearText(hunt({}))).toBeNull();
  });

  it('describes permits and how to apply', () => {
    expect(permitText(hunt({ unit: 'permits', available: 30, feeAdult: 130, feeYouth: 0 }))).toBe('30 permits · $130 per adult · free for youth');
    expect(permitText(hunt({ unit: 'groups', available: 1, feeAdult: 0 }))).toBe('1 group · free for adults');
    expect(permitText(hunt({}))).toBeNull();
    expect(applyText(hunt({ appFee: 3, groupSize: '1–4 people per application', aphRequired: true }))).toBe(
      '$3 application fee per adult · 1–4 people per application · adults need the APH permit to apply',
    );
    expect(applyText(hunt({ appFee: 0 }))).toBe('No application fee');
  });

  it('summarizes harvest, largest first', () => {
    const s = { season: '2025-26', hunts: 4, hunters: 40, successful: 9, harvest: { hog: 3, deer: 12, exotic: 1 } };
    expect(harvestText(s)).toBe('Deer 12 · Feral hog 3 · Exotics & aoudad 1');
    expect(harvestText(s, 1)).toBe('Deer 12 · +2 more');
    expect(harvestText({ ...s, harvest: {} })).toBe('None reported');
    expect(successRate(s)).toBe(23);
    expect(successRate({ ...s, hunters: 0 })).toBeNull();
  });
});
