# Texas Public Hunting Map

An interactive map of the public land in Texas where you can hunt. It covers TPWD Wildlife Management Areas and public hunting units, state parks and natural areas with drawn hunts, Army Corps of Engineers lakes, national forests and grasslands, national wildlife refuges, National Park Service units, BLM land and military bases with public hunting programs. For each place it shows what you need to hunt there, the legal game, TPWD drawn hunts with last season's odds, current and past weather, and other field conditions.

It is a static web app. The land data is built ahead of time into `public/data/`. Weather, water, drought and wildlife data are fetched live in the browser from free public APIs that need no keys, so there is no server to run.

## What's on the map

326 places, colored by what you need to hunt there:

| Land type | Places | Typical access |
|---|---:|---|
| TPWD Wildlife Management Areas | 80 | APH permit, drawn hunts, or both |
| TPWD Public Hunting Lands | 29 | APH permit; drawn hunts on state forests, a city lake and leased private ranches |
| TPWD dove & small game leases | 99 | APH permit, in season |
| State parks & natural areas | 50 | Drawn hunts; 7 are also in the APH program |
| Army Corps of Engineers lakes | 27 | License only or a USACE permit; a few drawn hunts; 3 closed |
| National forests & grasslands | 10 | License; APH on the WMA units inside them |
| National wildlife refuges | 20 | Refuge permit; big game usually drawn; 2 closed |
| National Park Service | 7 | NPS permit or license where open; 3 closed |
| Bureau of Land Management | 1 | Drawn hunts |
| Military bases | 3 | Installation access and hunting permit |

The map colors are:

- **APH permit** (blue)
- **License or agency permit** (green)
- **Drawn or restricted hunts only** (orange)
- **Not verified** (gray): public land where the hunting status hasn't been confirmed.
- **Closed** (hatched): hidden unless you ask for it.

Closer in, TPWD units show their compartments, no-hunt zones, private inholdings, parking areas, campsites, boat ramps, blinds and water troughs.

All 138 TPWD drawn-hunt areas for 2026-27 are on the map. Where an area is not already a mapped unit (most state parks and natural areas, the state forests and TPWD's hunts on leased private ranches), it was added with its PAD-US boundary, or as a point when no boundary was available. TPWD gives the location of private-ranch hunts only to drawn hunters, so those points mark the general area and have no directions link.

## Features

- **Filters:**
  - Search by name, county, unit number or agency.
  - Land type, game (deer, turkey, hog, dove, waterfowl, quail, small game, migratory birds, javelina, exotics, alligator, predators), permit type, status, agency, county, ecoregion and minimum size.
  - Method: rifle, shotgun, muzzleloader, archery (crossbows included) or air gun. With game chosen too, a place matches only where that game may be taken with that method, so "deer + archery" finds archery deer hunting, not a place where bows are for hogs and rifles for deer.
  - Distance from a town, coordinates or your location, with a radius.
  - Every filter chip shows how many places it would match.
- **Sorting:** nearest, name, size or least pressure (fewest nearby people per public acre). The list and the map stay in sync.
- **Layers:**
  - **Color places by** access (the default) or **hunting pressure**: a five-step blue scale from very low to very high local demand, with gray for places without an estimate (drawn hunts only, or not verified). The legend counts places at each level, and the list swatches follow the map.
  - Dove, duck, goose and sandhill crane zones; counties; Gould ecoregions; TPWD boat ramps; CWD detections.
  - **Forest roads open to vehicles** in the national forests and grasslands, from the Forest Service Motor Vehicle Use Maps: roads for highway-legal vehicles, routes open to OHVs, and seasonal roads drawn dashed on the days they are closed. Click a road for its open dates, vehicles and surface. Roads not on these maps are closed to motor vehicles.
  - Live weather radar, the U.S. Drought Monitor, NLCD land cover and USGS hydrography.
  - Basemaps: map, streets, topo and satellite.
- **Rules & access tab:**
  - What you need (APH, on-site registration, agency permits, drawings).
  - Legal game and season lines from the TPWD map booklet or the managing agency's guide.
  - Hunting pressure: how crowded a place is likely to be, from up to three measures. **Local demand** (every place open without a draw): people living within 60 miles per acre of public hunting land open without a draw in that radius, with its rank among all places as a five-step level. **Reported hunting visits** (refuges, NPS units, and the national forests and grasslands as one figure), from the FY 2024 interagency visitation report. **Drawn hunts**: last season's hunters per hunt period, and acres per hunter.
  - Weapons and methods: a table of the methods for each game, and whether each row comes from the area's rules, its TPWD drawn hunts, or Texas statewide law (where the area lists no rule), followed by the area's own weapon text.
  - Official links.
  - Other public land within 30 miles.
- **Drawn hunts tab** (on the 131 places with TPWD drawn hunts):
  - Every 2026-27 hunt: dates, permits or groups, fees, group size, application deadline, and whether TPWD is taking applications now.
  - Last season's applications per permit (your draw odds) and hunter success.
  - Bag limits, legal means, hunt method, baiting, age rules, standby notes and the TPWD brochure.
  - Results by season since 2020-21: hunts, hunters, share who took game, and the harvest by species.
- **Weather tab:**
  - National Weather Service alerts and current conditions.
  - Barometric pressure trend and a 7-day forecast.
  - **Hunt windows**: average conditions for the first and last hours of legal light, including the wind direction, so you can plan your approach.
  - Hourly charts.
  - The last 30 days compared with the same dates a year earlier.
- **Conditions tab:**
  - Legal shooting hours for the next 7 days, sun and moon times, and solunar periods.
  - Lake level and storage (TWDB) and nearby USGS stream gauges.
  - **Tides** on the 27 coastal places within 10 miles of a NOAA station: highs and lows for three days, and a chart of the predicted tide with the measured water level. On the Texas coast the wind often moves more water than the tide, so the gap between the two matters.
  - **Crops nearby** (USDA Cropland Data Layer 2025, on 296 places; not on the largest lands or where the location is withheld): what farms grew in a box reaching 2 miles past the land, with the acres of dove foods (sunflower, wheat, sorghum, corn, millet and others) and waterfowl and crane foods (rice, corn, wheat, sorghum, soybeans and others).
  - **Game birds on eBird:** the latest report of each duck, goose, dove, crane, rail, quail and turkey species near the land over the last 7, 14 or 30 days, with a warning when a protected Whooping Crane has been reported nearby. This needs your own free [eBird API key](https://ebird.org/api/keygen); the key stays in your browser and is sent only to eBird.
  - Drought category, iNaturalist game sightings nearby, CWD detections within 25 miles, and boat ramps.
- **Sharing:** the whole view lives in the URL, so you can bookmark or share it.
- **Display:** light and dark mode, a phone layout with a bottom sheet, keyboard navigation, and table views for the charts.

## Getting started

Requires Node.js 22.

```sh
npm install
npm run dev        # http://localhost:5173
```

Other scripts:

```sh
npm test           # unit tests (Vitest)
npm run typecheck  # app, tests and data pipeline
npm run build      # static site in dist/
npm run preview    # serve dist/ locally
```

## Deploying

`npm run build` writes a static site to `dist/`, data included. Asset paths are relative, so you can host it from any folder on any static host: GitHub Pages, Netlify, Cloudflare Pages, S3 or a plain web server.

## Data sources

### Built into `public/data` by the pipeline

| Source | Used for |
|---|---|
| [TPWD Public Hunt Locator](https://tpwd.texas.gov/arcgis/rest/services/Wildlife/TPWD_PublicHuntLocatorMap/MapServer) | APH units, dove leases, unit details |
| [TPWD Public Hunting Lands Map Booklet](https://tpwd.texas.gov/huntwild/hunt/public/annual_public_hunting/) (2026-27) | Legal game, on-site registration, means and methods |
| [TPWD open data](https://services1.arcgis.com/1mtXwieMId59thmg/arcgis/rest/services) | WMA boundaries, hunting zones, counties, ecoregions, boat ramps, CWD detections |
| [USACE Fort Worth District Hunting Guide](https://www.swf-wc.usace.army.mil/lake/Fort%20Worth%20District%20Hunting%20Guide%202026-2027_FINAL_11%20AUG%202026.pdf) (2026-27) | Lake-by-lake hunting rules, transcribed by hand |
| [TPWD Public Hunt Drawings](https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/hunt-areas.phtml) (2026-27) | Drawn-hunt areas and their hunts: dates, permits, fees, deadlines, rules, last season's applications and success |
| [TPWD drawn-hunt harvest data](https://tpwd.texas.gov/huntwild/hunt/public/public_hunt_drawing/statistics/) (2020-21 to 2025-26) | Hunters, success and harvest by area and season |
| [USGS PAD-US 4.1](https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview) | Boundaries for Corps, Forest Service, NPS, BLM and military land, state parks and natural areas, and state forests |
| [USACE Tulsa District site boundaries](https://services8.arcgis.com/GvI5dZtQIoT0Fznq/arcgis/rest/services/SiteAreaFee/FeatureServer) | Lake Texoma |
| [USFWS Interest boundaries](https://services.arcgis.com/QVENGdaPbd4LUkLV/arcgis/rest/services/FWSInterest_Simplified_Authoritative/FeatureServer) | National wildlife refuges |
| [50 CFR 32.62](https://www.ecfr.gov/current/title-50/chapter-I/subchapter-C/part-32/section-32.62), [USFS](https://www.fs.usda.gov/r08/texas/recreation/explore-forest/hunting-nfgt) and [NPS](https://www.nps.gov/) hunting pages | Rules for refuges, national forests and park units |
| [USDA NASS Cropland Data Layer](https://www.nass.usda.gov/Research_and_Science/Cropland/SARS1a.php) 2025, through [CropScape](https://nassgeodata.gmu.edu/CropScape/) | Crop acres around each land |
| [NOAA CO-OPS station lists](https://api.tidesandcurrents.noaa.gov/mdapi/prod/) | Tide stations within 10 miles of each land |
| [USFS Motor Vehicle Use Maps](https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer) | Forest roads and trails open to motor vehicles, with their seasons |
| [Water Data for Texas](https://www.waterdatafortexas.org/reservoirs/statewide) | Reservoir level snapshot |
| [U.S. Census TIGERweb](https://tigerweb.geo.census.gov/) | Texas outline |

### Fetched live in the browser

| Source | Used for |
|---|---|
| [Open-Meteo](https://open-meteo.com/) | Forecast, the last 30 days, last year's archive (ERA5) and place search |
| [National Weather Service API](https://www.weather.gov/documentation/services-web-api) | Active alerts |
| [USGS Water Data API](https://api.waterdata.usgs.gov/) | Stream flow and gauge height |
| [U.S. Drought Monitor](https://droughtmonitor.unl.edu/) | Drought category at the land, and the map layer |
| [iNaturalist](https://www.inaturalist.org/) | Game species observed nearby |
| [eBird API 2.0](https://documenter.getpostman.com/view/664302/S1ENwy59) (Cornell Lab of Ornithology) | Recent game-bird reports, with your own key |
| [NOAA Tides & Currents](https://api.tidesandcurrents.noaa.gov/api/prod/) | Tide predictions and measured water levels |
| [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/) | NEXRAD radar tiles |
| [MRLC NLCD 2021](https://www.mrlc.gov/) | Land cover layer |
| [USGS The National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map) | Topo and satellite basemaps, hydrography |
| [OpenFreeMap](https://openfreemap.org/) | Vector basemaps ([OpenStreetMap](https://www.openstreetmap.org/copyright) data) |

Sun and moon times are computed on the device with [SunCalc](https://github.com/mourner/suncalc).

## Rebuilding the data

```sh
npm run data                # fetch what isn't cached yet, then write public/data
npm run data -- --refresh   # fetch everything again
npm run data:offline        # rebuild from the cache only, no network
```

Responses are cached in `.cache/`, which git ignores, and reused until you pass `--refresh`. A full run from scratch can take several minutes, because the ArcGIS services are queried politely in small batches.

Some parts change every season and need a yearly update:

- the map booklet file names in `scripts/build-data/sources/tpwd.ts`;
- the USACE guide URL and the hand-transcribed lake rules in `scripts/build-data/sources/usace.ts`;
- the refuge, forest and park entries in `scripts/build-data/sources/federal.ts`.

Hunting pressure is worked out in `scripts/build-data/sources/pressure.ts` from the 2020 census population-weighted tract centers (Texas, Oklahoma, Louisiana, New Mexico and Arkansas) and the hunting visits in Table B of the [FY 2024 Interagency Recreation Visitation Data Report](https://ridb.recreation.gov/downloads/FY2024%20Interagency%20Recreation%20Visitation%20Data%20Report.pdf), transcribed by hand. Update `HUNTING_VISITS` when a newer report comes out.

Legal methods by game are worked out in `scripts/build-data/means.ts`. It reads each drawn hunt's "means allowed", and the area's weapons line, notes and legal-game labels with patterns written for the wording TPWD, the Corps and the federal agencies use. Where an area names no rule, it uses Texas statewide means and methods (migratory birds: shotgun or archery; game animals and upland birds: any legal firearm or archery; air guns for small game, hogs and predators), and marks the row "Texas law". Alligators are left out because their legal means are special. When new booklet wording appears, add a case to `tests/scripts/means.test.ts`.

`npm test` includes checks on the committed data: unique ids, known codes, boundaries inside Texas, label points inside their land, and counts that match `meta.json`. These checks catch most pipeline mistakes before they reach the map.

## Project layout

```
src/                 web app (React + MapLibre GL)
  components/        panels, list, legend, layer control, charts
  lib/               filters, map style, weather, astronomy, live data, formatting
scripts/build-data/  data pipeline (run with tsx)
public/data/         built data the app loads
tests/               unit tests; tests/scripts covers the pipeline and the data
```

## Before you go

This is not an official source. Boundaries can be approximate or out of date, and permits, seasons and closures change during the year.

- Hunting pressure is an estimate. Local demand counts residents, not hunters, uses straight-line distance, and counts whole outlines (Lake Texoma's includes the lake). No agency publishes visit counts for Corps lakes or most TPWD units.
- Methods are read from the published rules by pattern and can miss a rule; rows marked "Texas law" have no area rule on file.
- Corps of Engineers outlines show the whole project, including the lake, parks and other areas closed to hunting.
- Gray "not verified" land is public, but whether hunting is allowed there has not been confirmed.
- Always check the managing agency's current map and rules, and the TPWD Outdoor Annual for your county.
- Posted signs on site override anything shown here.
- Solunar ratings are traditional folklore, not a forecast.

## Ideas for more data

These would add the most for finding public hunting opportunities:

- **County burn bans** (Texas A&M Forest Service): for campfires at camp.
- **Deer breeding dates by region** (TPWD rut studies): to time a trip.
- **NWS river forecasts:** expected flood stages at the gauges already shown, for river-bottom access.
- **A weekly data refresh job** in CI, to keep reservoir levels and boundaries current.

## License

MIT. Each data source keeps its own terms; see the links above.
