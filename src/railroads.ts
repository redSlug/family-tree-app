/**
 * Railroads and the first New York subway, drawn on the Map map while the year slider is at or after their opening.
 * Opening years are from sources (the B&O 1830 and 1853, Lexington and Ohio 1834, Louisville and Nashville 1859, the transcontinental 10 May 1869,
 * the Katy at the Red River in late 1872, the Santa Fe to Los Angeles by 1887, the Rock Island at the Red River 1892, the New York subway
 * 27 October 1904). Routes are drawn approximately between the towns named. [lat, lon] points.
 */
export interface Rail {
  name: string;
  /** The year it opened, or the year it reached the place named */
  year: number;
  /** One line about it, shown in the right-hand panel in the year it opens */
  note: string;
  color: string;
  points: Array<[number, number]>;
}

export const RAILS: Rail[] = [
  { name: 'Baltimore & Ohio, first section', year: 1830, note: 'Opens 24 May 1830, Baltimore to Ellicott’s Mills, Maryland.', color: '#8a3b12', points: [[39.2904, -76.6122], [39.2673, -76.7983]] },
  { name: 'Lexington & Ohio', year: 1834, note: 'The first railroad in Kentucky arrives at Frankfort on 30 January 1834.', color: '#8a3b12', points: [[38.0406, -84.5037], [38.2009, -84.8733]] },
  { name: 'Baltimore & Ohio to Wheeling', year: 1853, note: 'The B&O reaches the Ohio River in 1852 and Wheeling on 1 January 1853.', color: '#8a3b12', points: [[39.2673, -76.7983], [39.3257, -77.7389], [39.6529, -78.7625], [39.3412, -80.017], [40.064, -80.7209]] },
  { name: 'Louisville & Nashville', year: 1859, note: 'After years of building, the L&N spans the 180-odd miles from Louisville to Nashville in 1859.', color: '#8a3b12', points: [[38.2527, -85.7585], [36.9685, -86.4808], [36.1627, -86.7816]] },
  {
    name: 'First transcontinental railroad',
    year: 1869,
    note: 'The Central Pacific and Union Pacific meet at Promontory Summit, Utah, on 10 May 1869. Passengers reach Oakland that November.',
    color: '#d62828',
    points: [[41.2565, -95.9345], [41.14, -104.82], [41.618, -112.5497], [39.53, -119.81], [38.5816, -121.4944], [37.8044, -122.2712]],
  },
  { name: 'The Katy through Indian Territory', year: 1872, note: 'The Missouri, Kansas & Texas reaches the Red River late in 1872, crossing Indian Territory.', color: '#8a3b12', points: [[37.0386, -95.0894], [33.7557, -96.5367]] },
  { name: 'Santa Fe to Los Angeles', year: 1887, note: 'By 1887 the Santa Fe main line is complete from Chicago to Los Angeles.', color: '#8a3b12', points: [[41.8781, -87.6298], [39.0997, -94.5786], [35.0844, -106.6504], [34.8958, -117.0173], [34.0522, -118.2437]] },
  { name: 'Rock Island to the Red River', year: 1892, note: 'The Rock Island enters Oklahoma Territory in 1888 and reaches the Red River in 1892, following the Chisholm Trail.', color: '#8a3b12', points: [[37.0, -97.6], [35.4676, -97.5164], [34.0, -97.9]] },
  {
    name: 'New York subway',
    year: 1904,
    note: 'The first line opens 27 October 1904: 9.1 miles from City Hall to Grand Central, Times Square and 145th Street. Over 150,000 ride on the first day.',
    color: '#1a56b0',
    points: [[40.7127, -74.0059], [40.7527, -73.9772], [40.758, -73.9855], [40.8236, -73.95]],
  },
];

/** Total miles of railroad in the United States. Figures repeated across several sources and joined by straight lines between them; not yet checked against the Census tables, so shown as "about". 1916 (254,251 miles of route) is the peak. */
const MILES: Array<[number, number]> = [[1830, 23], [1840, 2818], [1850, 9021], [1860, 30626], [1870, 52922], [1880, 93267], [1890, 163597], [1900, 193346], [1910, 240293], [1916, 254251]];
export const MILES_PEAK_YEAR = 1916;

export function milesIn(year: number): number | undefined {
  if (year < MILES[0][0]) return undefined;
  const last = MILES[MILES.length - 1];
  if (year >= last[0]) return last[1];
  for (let i = 1; i < MILES.length; i++) {
    const [y1, m1] = MILES[i];
    if (year <= y1) {
      const [y0, m0] = MILES[i - 1];
      return Math.round(m0 + ((m1 - m0) * (year - y0)) / (y1 - y0));
    }
  }
  return undefined;
}
