/** Historic routes drawn on the map while the year slider is inside their dates. [lat, lon] points. */
export interface MapRoute {
  name: string;
  /** Only shown for one side of the family: 0 = the first side in the data's views.sides, 1 = the second */
  sideIndex?: number;
  start: number;
  end: number;
  color: string;
  /** Map view to open when the route's button is clicked (default: United States) */
  view?: string;
  /** Plays the family-dots animation when its button is clicked */
  animate?: boolean;
  /** A place the route leads to, drawn as a star with its name */
  destination?: { name: string; lat: number; lon: number };
  points: Array<[number, number]>;
}

export const ROUTES: MapRoute[] = [
  {
    name: 'Choctaw removal',
    start: 1831,
    end: 1833,
    animate: true,
    view: 'Heartland',
    color: '#ff1f1f',
    points: [[33.0, -89.0], [32.4, -90.9], [34.7, -92.3], [35.3, -94.6], [34.7, -95.1]],
  },
  {
    name: 'Trail of Tears (Cherokee, northern route)',
    start: 1838,
    end: 1839,
    destination: { name: 'Tahlequah, capital of the Cherokee Nation (from 1839)', lat: 35.915, lon: -94.97 },
    animate: true,
    view: 'Heartland',
    color: '#ff1f1f',
    points: [[34.5, -84.9], [36.2, -86.8], [36.9, -87.5], [37.4, -88.5], [37.3, -89.5], [37.2, -93.3], [36.1, -94.2], [35.9, -95.0]],
  },
];

/** An area of the map drawn as a shaded region while the slider is inside its years. [lat, lon] outline. Approximate. */
export interface MapArea {
  name: string;
  start: number;
  end: number;
  note: string;
  /** Where the name is written [lat, lon], kept clear of the routes */
  labelAt: [number, number];
  points: Array<[number, number]>;
}

/**
 * Indian Territory: the land west of Arkansas set aside from 1830 for removed tribes. It covered what is now Oklahoma (without the
 * Panhandle) until 1889, then shrank to the eastern part when Oklahoma Territory was opened, and ended with statehood in 1907.
 * The outlines are rough: good for seeing who was in or near it, not for surveying.
 */
export const INDIAN_TERRITORY: MapArea[] = [
  {
    name: 'Indian Territory',
    start: 1834,
    end: 1889,
    note: 'Roughly present-day Oklahoma without the Panhandle.',
    labelAt: [34.4, -98.3],
    points: [[37.0, -94.62], [37.0, -100.0], [34.56, -100.0], [34.0, -98.1], [33.85, -96.0], [33.64, -94.48], [35.39, -94.43], [36.5, -94.62]],
  },
  {
    name: 'Indian Territory (eastern part)',
    start: 1890,
    end: 1907,
    note: 'What was left after Oklahoma Territory was opened to settlers in 1889–90; the western edge is approximate.',
    labelAt: [34.3, -96.4],
    points: [[37.0, -94.62], [37.0, -96.2], [36.0, -96.5], [35.2, -96.9], [34.6, -98.0], [34.0, -98.1], [33.85, -96.0], [33.64, -94.48], [35.39, -94.43], [36.5, -94.62]],
  },
];

/**
 * Native nations, labelled at roughly where each lived in the 1800s. Approximate: homelands were large, shared and changed over time.
 * `to` hides a homeland after the nation's forced removal; `from` shows a nation's land in Indian Territory from its removal on.
 * A `capital` is drawn as a star from `from`.
 */
export interface Nation {
  name: string;
  lat: number;
  lon: number;
  from?: number;
  to?: number;
  capital?: { name: string; lat: number; lon: number };
}

export const NATIONS: Nation[] = [
  // The Five Nations in the Southeast, until their removals (Choctaw 1831–33, Creek 1836, Chickasaw 1837, Cherokee 1838–39)
  { name: 'Cherokee', lat: 35.0, lon: -84.4, to: 1838 },
  { name: 'Muscogee (Creek)', lat: 32.6, lon: -85.9, to: 1836 },
  { name: 'Choctaw', lat: 32.7, lon: -89.6, to: 1832 },
  { name: 'Chickasaw', lat: 34.4, lon: -88.8, to: 1837 },
  { name: 'Seminole', lat: 28.2, lon: -81.6 },
  // Their nations in Indian Territory after removal
  { name: 'Cherokee Nation', lat: 36.25, lon: -95.15, from: 1839, capital: { name: 'Tahlequah', lat: 35.915, lon: -94.97 } },
  { name: 'Muscogee (Creek) Nation', lat: 35.55, lon: -96.1, from: 1836 },
  { name: 'Choctaw Nation', lat: 34.45, lon: -95.4, from: 1831 },
  { name: 'Chickasaw Nation', lat: 34.3, lon: -97.2, from: 1837 },
  { name: 'Seminole Nation', lat: 35.1, lon: -96.6, from: 1842 },
  // The Plains, the West and the North
  { name: 'Lakota', lat: 44.3, lon: -102.3 },
  { name: 'Pawnee', lat: 41.3, lon: -98.6 },
  { name: 'Omaha', lat: 42.2, lon: -96.5 },
  { name: 'Osage', lat: 37.7, lon: -96.0 },
  { name: 'Comanche', lat: 32.9, lon: -101.6 },
  { name: 'Cheyenne and Arapaho', lat: 40.0, lon: -102.6 },
  { name: 'Diné (Navajo)', lat: 36.2, lon: -109.6 },
  { name: 'Apache', lat: 33.3, lon: -108.6 },
  { name: 'Ute', lat: 38.9, lon: -108.6 },
  { name: 'Shoshone', lat: 43.2, lon: -111.6 },
  { name: 'Nez Perce', lat: 45.9, lon: -116.4 },
  { name: 'Haudenosaunee (Iroquois)', lat: 42.9, lon: -76.1 },
  { name: 'Ojibwe', lat: 46.9, lon: -90.6 },
  { name: 'Ho-Chunk', lat: 43.7, lon: -89.9 },
];
