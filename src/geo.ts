/**
 * Turns the free-text place names in family.json ("Springfield, Sangamon, Illinois, USA") into map points.
 * Rules are tried in order, most specific first; unmatched places fall back to a state, then a country.
 * The family's own towns come from the data ("places" in family.json, see setPlaces); add one there when a place shows up without a pin.
 */

export interface Loc {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

type Rule = [RegExp, string, string, number, number];

/** One place the family's records mention, from the data (family.json "places"): a pattern to match in a place name, and its map point. */
export interface PlaceRule {
  /** A regular expression (lower case) matched against the place text, e.g. "san francisco|golden gate" */
  match: string;
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** For places outside the United States: the country shown beside the name */
  country?: string;
}

// Filled in by setPlaces when the data loads, so every module that imported locate() sees the family's places.
let PLACES: Rule[] = [];
let COUNTRY: Record<string, string> = {};

/** Loads the family's own places from the data. Unknown places still fall back to a state below. */
export function setPlaces(list: PlaceRule[] = []): void {
  PLACES = list.flatMap((r): Rule[] => {
    try {
      return [[new RegExp(r.match), r.id, r.name, r.lat, r.lon]];
    } catch {
      return [];
    }
  });
  COUNTRY = Object.fromEntries(list.filter((r) => r.country).map((r) => [r.id, r.country!]));
  cache.clear();
}

/** Fallbacks: a whole state, when the record names nothing smaller. */
const STATES: Array<[RegExp, string, string, number, number]> = [
  [/california|, ca\b/, 'CA', 'California', 37.2, -119.7],
  [/new york|, ny\b/, 'NY', 'New York', 42.9, -75.5],
  [/north carolina|, nc\b/, 'NC', 'North Carolina', 35.5, -79.4],
  [/south carolina|, sc\b/, 'SC', 'South Carolina', 33.9, -80.9],
  [/virginia|, va\b/, 'VA', 'Virginia', 37.5, -78.8],
  [/kentucky|, ky\b/, 'KY', 'Kentucky', 37.5, -85.3],
  [/tennessee|, tn\b/, 'TN', 'Tennessee', 35.8, -86.4],
  [/alabama|, al\b/, 'AL', 'Alabama', 32.8, -86.8],
  [/illinois|, il\b/, 'IL', 'Illinois', 40.0, -89.2],
  [/indiana|, in\b/, 'IN', 'Indiana', 39.9, -86.3],
  [/ohio|, oh\b/, 'OH', 'Ohio', 40.3, -82.8],
  [/missouri|, mo\b/, 'MO', 'Missouri', 38.4, -92.5],
  [/arkansas|, ar\b/, 'AR', 'Arkansas', 34.9, -92.4],
  [/oklahoma|, ok\b/, 'OK', 'Oklahoma', 35.6, -97.5],
  [/texas|, tx\b/, 'TX', 'Texas', 31.5, -99.3],
  [/florida|, fl\b/, 'FL', 'Florida', 28.6, -82.4],
  [/nevada|, nv\b/, 'NV', 'Nevada', 39.3, -116.6],
  [/pennsylvania|, pa\b/, 'PA', 'Pennsylvania', 40.9, -77.8],
  [/maryland|, md\b/, 'MD', 'Maryland', 39.0, -76.8],
  [/new jersey|, nj\b/, 'NJ', 'New Jersey', 40.1, -74.7],
  [/oregon|, or\b/, 'OR', 'Oregon', 43.9, -120.6],
  [/vermont|, vt\b/, 'VT', 'Vermont', 44.0, -72.7],
];


/** The name to show for a place: the country is added when it is not the United States (which is taken as read). */
export function placeLabel(loc: Loc): string {
  const c = COUNTRY[loc.id];
  return c && !loc.name.endsWith(c) && loc.name !== c ? `${loc.name}, ${c}` : loc.name;
}

const cache = new Map<string, Loc | null>();

/** Best map point for a place string. `state` is the two-letter code some records carry. */
export function locate(place?: string, state?: string): Loc | undefined {
  const key = `${place ?? ''}|${state ?? ''}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit ?? undefined;
  let found: Loc | null = null;
  const text = (place ?? '').toLowerCase();
  if (text) {
    for (const [re, id, name, lat, lon] of PLACES) {
      if (re.test(text)) {
        found = { id, name, lat, lon };
        break;
      }
    }
    if (!found) {
      for (const [re, abbr, name, lat, lon] of STATES) {
        if (re.test(text)) {
          found = { id: `state-${abbr}`, name, lat, lon };
          break;
        }
      }
    }
  }
  if (!found && state) {
    const s = STATES.find((x) => x[1] === state);
    if (s) found = { id: `state-${s[1]}`, name: s[2], lat: s[3], lon: s[4] };
  }
  cache.set(key, found);
  return found ?? undefined;
}

/** Rough continent outlines, [lon, lat]. Enough to place pins; not a cartographic map. */
export const LAND: Array<Array<[number, number]>> = [
  [[-168,66],[-156,71],[-125,70],[-95,72],[-80,73],[-62,66],[-56,52],[-66,45],[-75,38],[-81,31],[-80,25],[-87,30],[-97,27],[-97,19],[-87,21],[-83,10],[-78,8],[-86,12],[-95,16],[-106,23],[-112,29],[-110,23],[-118,32],[-124,40],[-124,48],[-135,58],[-150,60],[-165,60]],
  [[-78,8],[-60,10],[-50,0],[-35,-6],[-40,-22],[-58,-38],[-66,-46],[-70,-55],[-75,-48],[-72,-30],[-70,-18],[-81,-5],[-78,2]],
  [[-10,36],[-9,43],[-2,47],[-5,48],[2,51],[5,54],[8,57],[10,59],[5,62],[15,69],[30,71],[60,69],[80,73],[110,77],[140,72],[170,69],[180,66],[160,60],[155,50],[142,46],[135,35],[128,36],[122,40],[122,30],[110,20],[106,10],[100,8],[104,1],[98,16],[92,22],[80,15],[77,8],[72,20],[66,25],[57,26],[48,30],[50,24],[58,22],[43,13],[35,28],[34,31],[27,37],[23,38],[19,42],[12,44],[16,38],[8,44],[3,43],[-1,37]],
  [[-17,21],[-10,35],[10,37],[32,31],[35,28],[43,12],[51,12],[40,-5],[40,-15],[33,-26],[20,-35],[14,-22],[12,-5],[9,4],[-8,4],[-17,14]],
  [[114,-22],[130,-12],[142,-11],[153,-26],[146,-39],[135,-35],[115,-34]],
  [[-9,51.5],[-6,55],[-5,58.5],[0,58],[2,53],[1,51],[-5,50]],
];
