import { describe, expect, it } from 'vitest';
import {
  areaKind,
  candidatesFor,
  harvestGroup,
  harvestKey,
  htmlText,
  isoDates,
  matchArea,
  nameTokens,
  parseAreaPage,
  parseCsv,
  parseHarvest,
  speciesOfHunts,
  splitName,
  type AreaKind,
} from '../../scripts/build-data/sources/drawn.ts';
import { land } from '../fixtures.ts';

// Two hunts trimmed from a TPWD hunt-area page (markup as served, spacing kept).
const PAGE = `
<div class="list-wrapper details"><ol><li><a href="#ADE" title="Archery Deer">Archery Deer</a></li></ol></div>
<section id="ADE">
  <div id="13954" class="header">
    <div class="left">
      <span class="title">Archery Deer</span>
      <a class="download-link" href="/huntwild/hunt/public/public_hunt_drawing/brochures/ALLCP.pdf" title="Download Archery Deer Brochure">
        <span class="download"><span class="fa fa-arrow-circle-down" aria-hidden="true"></span> Download Archery Deer Brochure</span>
      </a>
    </div>
    <div class="right">
      <span class="price expired">$ 3.00</span> <span class="type">/adult</span><div class="button expired"><span class="expired">EXPIRED</span></div>
    </div>
  </div>
  <div class="clear-both"></div>
  <div class="alert">
    <div class="notices">
      <span>Archery Endorsement (Type 135) is required.</span>
      <span></span>
      <br />
      <span>Standbys may be available. Please call area to confirm.</span>
    </div>
    <div class="limits">
      <strong>Application Deadline Expired: August 15, 2026</strong>
      <strong>1 &ndash; 4 people per application</strong>
    </div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">Hunt Dates</div>
    <div class="data-row">
      <div class="data-cell first ">
        Dec 01, 2026 –
        Dec 04, 2026							</div>
      <div class="data-cell">
        Dec 08, 2026 –
        Dec 11, 2026							</div>
    </div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">Bag Limit</div>
    <div class="data-row">
      <div class="data-cell full">
      Two White-tailed Deer; Either Sex; Limit One Antlerless and One Buck <hr />Unlimited Feral Hogs <hr />Unlimited Coyotes 							</div>
    </div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">
    ONLY MEANS ALLOWED						</div>
    <div class="data-row">
      <div class="data-cell full">
      All Archery Equipment 							</div>
    </div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">Hunt Method</div>
    <div class="data-row">
      <div class="data-cell full">
        Compartment										; Hunters are strongly encouraged to bring portable blinds and chairs.	</div>
    </div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">Permits</div>
    <div class="data-row">
      <div class="data-cell first">Available:
        30										</div>
      <div class="data-cell">Fee per adult: $
        130.00										</div>
      <div class="data-cell">Fee per youth: $
        0.00										</div>
    </div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">Age Requirements</div>
    <div class="data-row">
      <div class="data-cell first">Youth ages:
        8-										16									</div>
      <div class="data-cell">Adult minimum age:
        17									</div>
    </div>
  </div>
  <div class="data-wrapper last">
    <div class="data-header">Last Year</div>
    <div class="data-row">
      <div class="data-cell first">Applications:
        2980									</div>
      <div class="data-cell">Permits/Groups:
        30									</div>
      <div class="data-cell">Success Rate:
        28%									</div>
    </div>
  </div>
</section>
<section>
  &nbsp;
</section>
<section id="EMS">
  <div id="14007" class="header">
    <div class="left">
      <span class="title">E-Postcard Multi-Species</span>
      <a class="download-link" href="javascript:alert(1)" title="Brochure">Brochure</a>
    </div>
    <div class="right">
      <span class="price">$ 0.00</span> <span class="type">/adult</span><div class="button"><a href="#">APPLY</a></div>
    </div>
  </div>
  <div class="alert">
    <div class="notices">
      <span>All adult hunters must possess a current Annual Public Hunting Permit (APH) to apply.</span>
    </div>
    <div class="limits">
      <strong>Application Deadline: January 15, 2027</strong>
      <a class='text-links' href="https://www.tpwd.texas.gov/huntwild/hunt/public/annual_public_hunting">2026 - 2027 Annual Public Hunting Permit</a> required to apply.
      <strong>1 – 3 people per application</strong>
    </div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">Hunt Dates</div>
    <div class="data-row"><div class="data-cell first ">Jan 30, 2027 – Feb 01, 2027</div></div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">MEANS NOT ALLOWED</div>
    <div class="data-row"><div class="data-cell full">Rimfire </div></div>
  </div>
  <div class="data-wrapper">
    <div class="data-header">Groups</div>
    <div class="data-row">
      <div class="data-cell first">Available: 3</div>
      <div class="data-cell">Fee per adult: $ 0.00</div>
    </div>
  </div>
</section>
`;

describe('parseAreaPage', () => {
  const [ade, ems] = parseAreaPage(PAGE);

  it('reads every hunt section and skips the spacer sections', () => {
    expect(parseAreaPage(PAGE).map((h) => h.code)).toEqual(['ADE', 'EMS']);
  });

  it('reads the header, notices and limits', () => {
    expect(ade.title).toBe('Archery Deer');
    expect(ade.brochure).toBe('https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/brochures/ALLCP.pdf');
    expect(ade.appFee).toBe(3);
    expect(ade.expired).toBe(true);
    expect(ade.deadline).toBe('2026-08-15');
    expect(ade.groupSize).toBe('1–4 people per application');
    expect(ade.standby).toBe(true);
    expect(ade.notes).toEqual(['Archery Endorsement (Type 135) is required.']);
    expect(ade.aphRequired).toBeUndefined();
  });

  it('reads the data blocks', () => {
    expect(ade.dates).toEqual([
      ['2026-12-01', '2026-12-04'],
      ['2026-12-08', '2026-12-11'],
    ]);
    expect(ade.bag).toEqual(['Two White-tailed Deer; Either Sex; Limit One Antlerless and One Buck', 'Unlimited Feral Hogs', 'Unlimited Coyotes']);
    expect(ade.meansAllowed).toBe('All Archery Equipment');
    expect(ade.method).toBe('Compartment; Hunters are strongly encouraged to bring portable blinds and chairs.');
    expect(ade).toMatchObject({ unit: 'permits', available: 30, feeAdult: 130, feeYouth: 0 });
    expect(ade.ages).toEqual(['Youth ages: 8–16', 'Adult minimum age: 17']);
    expect(ade.lastYear).toEqual({ applications: 2980, permits: 30, success: 28 });
  });

  it('handles group hunts, open applications and the APH requirement', () => {
    expect(ems.title).toBe('E-Postcard Multi-Species');
    expect(ems.expired).toBeUndefined();
    expect(ems.deadline).toBe('2027-01-15');
    expect(ems.aphRequired).toBe(true);
    expect(ems.groupSize).toBe('1–3 people per application');
    expect(ems.dates).toEqual([['2027-01-30', '2027-02-01']]);
    expect(ems.meansNotAllowed).toBe('Rimfire');
    expect(ems).toMatchObject({ unit: 'groups', available: 3, feeAdult: 0 });
    expect(ems.lastYear).toBeUndefined();
  });

  it('drops links that do not point to a Texas state site', () => {
    expect(ems.brochure).toBeUndefined();
  });

  it('derives game from titles and bag limits', () => {
    expect(speciesOfHunts([ade])).toEqual(['deer', 'hog', 'predator']);
  });
});

describe('text helpers', () => {
  it('decodes entities and collapses whitespace', () => {
    expect(htmlText('<b>Devil&#39;s</b>&nbsp; Sinkhole &amp; <i>more</i>')).toBe("Devil's Sinkhole & more");
  });

  it('reads dates in short and long forms', () => {
    expect(isoDates('Dec 01, 2026 – Jan 2, 2027')).toEqual(['2026-12-01', '2027-01-02']);
    expect(isoDates('Deadline: September 15, 2026')).toEqual(['2026-09-15']);
    expect(isoDates('Hunts 2026')).toEqual([]);
  });
});

const CSV = `﻿Season,Category,Area,Area Type,Period,Period Begin,Period End,Period Cancelled,Acreage Available,Permits Available This Period,Standby Available,Nbr Selected Hunters that Showed,Nbr Standby Hunter Applicants,Nbr Standby Applicants Selected,Nbr of Youth Participants,Total Nbr of Hunt Participants (Excludes Non-hunters),Nbr of Successful Hunters,Percentage of Successful Hunters,Targeted Species,Bucks / Male,Anterless / Female,Non-Targeted Species,Bucks / Male,Anterless / Female,Special Notes
2026,Archery Deer,Colorado Bend SP,State Park Unit,2,10/21/25,10/23/25,N,"5,000",25,Y,24,0,0,2,24,2,8%,White-tailed Deer,2,0,Feral Hogs,0,1,null
2026,Archery Deer,Colorado Bend SP,State Park Unit,2,10/21/25,10/23/25,N,"5,000",25,Y,24,0,0,2,24,null,0%,null,null,null,Axis Deer,1,0,null
2026,Gun Deer - Either Sex,Colorado Bend SP,State Park Unit,1,11/01/25,11/02/25,N,"5,000",10,N,10,0,0,0,10,5,50%,White-tailed Deer,3,2,Coyotes,0,0,"Note, with a comma"
2026,Gun Deer - Either Sex,Colorado Bend SP,State Park Unit,3,12/01/25,12/02/25,Y,"5,000",10,N,0,0,0,0,0,0,0%,White-tailed Deer,0,0,null,null,null,null
2026,Exotic,Kerr WMA,Wildlife Management Area Unit,1,1/10/26,1/12/26,N,"6,493",8,N,8,0,0,0,8,1,13%,Exotic Mammals,1,0,no data,0,0,null
,,,,,,,,,,,,,,,,,,,,,,,,
`;

describe('harvest data', () => {
  it('parses quoted fields, a BOM and blank rows', () => {
    const rows = parseCsv('a,"b, c",d\r\n"say ""hi""",2,3\n');
    expect(rows).toEqual([
      ['a', 'b, c', 'd'],
      ['say "hi"', '2', '3'],
    ]);
  });

  it('counts each hunt period once and sums the harvest by game group', () => {
    const byArea = parseHarvest(CSV, '2025-26');
    expect([...byArea.keys()]).toEqual(['Colorado Bend SP', 'Kerr WMA']);
    expect(byArea.get('Colorado Bend SP')).toEqual({
      season: '2025-26',
      hunts: 2, // the cancelled period is left out
      hunters: 34,
      successful: 7,
      harvest: { deer: 7, hog: 1, exotic: 1 },
    });
    expect(byArea.get('Kerr WMA')?.harvest).toEqual({ exotic: 1 });
  });

  it('maps harvest species labels to game groups', () => {
    expect(harvestGroup('White-tailed Deer or Mule Deer')).toBe('deer');
    expect(harvestGroup('Axis Deer')).toBe('exotic');
    expect(harvestGroup('Scimitar-Horned Oryx')).toBe('exotic');
    expect(harvestGroup('Alligator(s)')).toBe('alligator');
    expect(harvestGroup('Other Migratory Game Birds')).toBe('migratory');
    expect(harvestGroup('Rabbits/Hares')).toBe('small');
    expect(harvestGroup('null')).toBeUndefined();
    expect(harvestGroup('no data')).toBeUndefined();
  });

  it('joins harvest names to areas without merging a park and a WMA of the same name', () => {
    expect(harvestKey("Devil's Sinkhole SNA")).toBe('devils sinkhole sna');
    expect(harvestKey('Choke Canyon SP- Calliham Unit')).toBe(harvestKey('Choke Canyon SP - Calliham Unit'));
    expect(harvestKey('Powderhorn State Park')).not.toBe(harvestKey('Powderhorn WMA'));
  });
});

describe('matching hunt areas to lands', () => {
  const lands = [
    land({ id: 'caddo-wma', name: 'Caddo Lake WMA' }),
    land({ id: 'caddo-nwr', name: 'Caddo Lake NWR', category: 'refuge', agencies: ['TPWD', 'USFWS'] }),
    land({ id: 'lp-arroyo', name: 'Las Palomas WMA – Arroyo Colorado' }),
    land({ id: 'lp-anacua', name: 'Las Palomas WMA – Anacua Unit' }),
    land({ id: 'jdm-north', name: 'J. D. Murphree WMA – Big Hill Unit' }),
    land({ id: 'jdm-south', name: 'J. D. Murphree WMA – Salt Bayou Unit' }),
    land({ id: 'gh', name: 'Gene Howe WMA' }),
    land({ id: 'gh-pm', name: 'Gene Howe WMA – W.A. (Pat) Murphy' }),
    land({ id: 'mm', name: 'Mason Mountain WMA' }),
    land({ id: 'mm-rest', name: 'Mason Mountain WMA (outside the APH unit)', status: 'unknown' }),
    land({ id: 'lrgv', name: 'Lower Rio Grande Valley National Wildlife Refuge', category: 'refuge', agencies: ['USFWS'] }),
    land({ id: 'lrgv-lce', name: 'Lower Rio Grande Valley NWR – La Casita East', category: 'refuge' }),
    land({ id: 'trinity-nwr', name: 'Trinity River National Wildlife Refuge', category: 'refuge', agencies: ['USFWS'] }),
    land({ id: 'trinity-wma', name: 'Trinity River WMA' }),
    land({ id: 'caddo-ng', name: 'Caddo National Grassland – Ladonia', category: 'forest', agencies: ['TPWD', 'USFS'] }),
    land({ id: 'cooper-sp', name: 'Cooper Lake SP – South Sulphur Unit', category: 'state-park' }),
    land({ id: 'cooper-wma', name: 'Cooper WMA' }),
    land({ id: 'somerville', name: 'Somerville PHL', category: 'phl' }),
    land({ id: 'crossbar', name: 'Cross Bar Management Area (BLM)', category: 'blm', agencies: ['BLM'] }),
    land({ id: 'mcclellan', name: 'McClellan Creek National Grassland', category: 'forest', agencies: ['USFS'], center: [-100.9, 35.2] }),
  ];
  const cands = candidatesFor(lands);
  const ids = (name: string, kind: AreaKind, point?: [number, number], vague = false) =>
    matchArea({ name, kind, point, vague }, cands)
      .map((l) => l.properties.id)
      .sort();

  it('keeps WMAs and refuges with the same name apart', () => {
    expect(ids('Caddo Lake WMA', 'wma')).toEqual(['caddo-wma']);
    expect(ids('Caddo Lake NWR', 'nwr')).toEqual(['caddo-nwr']);
    expect(ids('Trinity River WMA', 'wma')).toEqual(['trinity-wma']);
  });

  it('matches units by name and areas that span several units', () => {
    expect(ids('Las Palomas WMA - Arroyo Colorado Unit', 'wma')).toEqual(['lp-arroyo']);
    expect(ids('J.D. Murphree WMA', 'wma')).toEqual(['jdm-north', 'jdm-south']);
    expect(ids('Gene Howe WMA', 'wma')).toEqual(['gh']);
    expect(ids('Mason Mountain WMA', 'wma')).toEqual(['mm', 'mm-rest']);
    expect(ids('Caddo National Grasslands WMA - Ladonia Unit', 'wma')).toEqual(['caddo-ng']);
  });

  it('falls back to the refuge name for refuge units', () => {
    expect(ids('Trinity River NWR - Boars Den', 'nwr')).toEqual(['trinity-nwr']);
    expect(ids('Lower Rio Grande Valley NWR - East Lake', 'nwr')).toEqual(['lrgv']);
    expect(ids('Lower Rio Grande NWR - Schaleben', 'nwr')).toEqual(['lrgv']);
  });

  it('matches state parks only to state parks', () => {
    expect(ids('Cooper Lake State Park', 'park')).toEqual(['cooper-sp']);
    expect(ids('Lake Somerville SP - Nails Creek Unit', 'park', [-96.6, 30.3])).toEqual([]);
  });

  it('uses the name after the county for other areas, and location last', () => {
    expect(ids('Potter County - Cross Bar Mgt. Area', 'other')).toEqual(['crossbar']);
    expect(ids('Lake McClellan Recreation Area', 'other', [-100.9, 35.2])).toEqual(['mcclellan']);
    // A point TPWD says is not the hunt location is not used.
    expect(ids('Lake McClellan Recreation Area', 'other', [-100.9, 35.2], true)).toEqual([]);
  });

  it('never matches private-land hunts or state forests to mapped land', () => {
    expect(ids('Comal County Ranch - The Nature Conservancy', 'private', [-97, 31])).toEqual([]);
    expect(ids('E.O. Siecke State Forest', 'stateForest', [-97, 31])).toEqual([]);
  });

  it('classifies areas by name and hunt categories', () => {
    expect(areaKind('Bandera County - The Nature Conservancy', ['PLA', 'PLE'])).toBe('private');
    expect(areaKind('Potter County - Cross Bar Mgt. Area', ['AMD', 'ADE'])).toBe('other');
    expect(areaKind('Seminole Canyon SP / HS', ['GDE'])).toBe('park');
    expect(areaKind('Devils River SNA - Del Norte Unit', ['GDM'])).toBe('park');
    expect(areaKind('I.D. Fairchild State Forest', ['YDE'])).toBe('stateForest');
    expect(areaKind('Aransas NWR', ['NAD'])).toBe('nwr');
    expect(areaKind('Granger PHL', ['EAD'])).toBe('phl');
    expect(areaKind('Sam Houston National Forest WMA', ['FSD'])).toBe('wma');
  });

  it('tokenizes names', () => {
    expect(nameTokens('J. D. Murphree WMA – Big Hill Unit')).toEqual(['murphree', 'big', 'hill']);
    expect(nameTokens('Paul & Toni Fox Burns WMA')).toEqual(['paul', 'toni', 'fox', 'burn']);
    expect(nameTokens('Longhorn Caverns SP')).toEqual(nameTokens('Longhorn Cavern State Park'));
    expect(nameTokens("Caddo National Grasslands WMA - Bois d'Arc Unit")).toEqual(nameTokens("Caddo National Grassland – Bois D'Arc"));
    expect(splitName('Choke Canyon SP- Calliham Unit')).toEqual({ base: 'Choke Canyon SP', tail: 'Calliham Unit' });
    expect(splitName('Ellis County-Three Curl Outfitters')).toEqual({ base: 'Ellis County-Three Curl Outfitters' });
  });
});
