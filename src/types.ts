// Shared by the web app (src/) and the build script (scripts/build-data.ts).

/** "potential" = the online tree marked it as a hint, or not yet backed by a record we hold. */
export type Confidence = 'confirmed' | 'potential';

export interface DatePlace {
  /** Free text: "15 Sep 1912", "abt 1887", "1885" */
  date?: string;
  place?: string;
  /** Country, e.g. "USA", "Ireland". Used for birth (country of birth). */
  country?: string;
  /** U.S. state, two-letter abbreviation, when the country is the USA, e.g. "CA" */
  state?: string;
  note?: string;
  /** Source ids (see Source.id) */
  sources?: string[];
  /** The picture at the top of this chapter of the person's story */
  picture?: ChapterPicture;
}

/** The picture at the top of a story chapter: a record (often a 'place' picture) and why it matters to this person */
export interface ChapterPicture {
  /** Source id */
  source: string;
  /** One sentence: what the picture shows and why it matters to this person */
  caption: string;
  /** Optional short note on what life was like there and then */
  background?: string;
}

export type FactType =
  | 'residence'
  | 'occupation'
  | 'military'
  | 'education'
  | 'immigration'
  | 'burial'
  | 'other';

export interface Fact {
  type: FactType;
  date?: string;
  place?: string;
  text: string;
  sources?: string[];
  /** A job read into the records rather than stated in one (occupation facts only) */
  inferred?: boolean;
  /** How sure the inference is */
  strength?: 'likely' | 'possible';
  /** Why the inference was made */
  basis?: string;
  /** Web pages that back this fact up, shown as links beside it */
  links?: Array<{ label: string; url: string }>;
  /** A heading for this chapter of the person's Journey (otherwise one is made from the type, e.g. "At work") */
  title?: string;
  /** Background about the world around the person, not a record about them: tagged "background" and never used as a place they lived */
  context?: boolean;
  /** The picture at the top of this chapter of the person's story */
  picture?: ChapterPicture;
}

export interface Person {
  id: string;
  name: string;
  /** Other spellings / names found in records (searchable) */
  aka?: string[];
  sex?: 'M' | 'F';
  /** Living people are hidden from the shared (public) build */
  living?: boolean;
  /** A stand-in box with no personal details (e.g. "Offspring"). Shown as it is, never blanked out like a living person. */
  generic?: boolean;
  birth?: DatePlace;
  death?: DatePlace;
  fatherId?: string;
  motherId?: string;
  facts?: Fact[];
  /** Shown to everyone who can see this person */
  notes?: string;
  /** Never exported to the shared build */
  privateNotes?: string;
  /** Things still to verify (conflicts between records, guesses) */
  flags?: string[];
  /** Up to three short, friendly open questions for the end of this person's Journey (otherwise a trimmed pick of the flags is used) */
  storyQuestions?: string[];
  /** Outside web pages for this person (e.g. their WikiTree profile) */
  links?: Array<{ label: string; url: string }>;
  /** Face thumbnail: crop (fractions x,y,w,h) of a source image */
  portrait?: { source: string; crop: [number, number, number, number] };
  /** Filled in by the build: thumbnail URL */
  portraitSrc?: string;
  confidence?: Confidence;
  /** Show this person beside their siblings in the chart (otherwise only ancestors are drawn) */
  showInTree?: boolean;
  /** With showInTree: also draw this person's other parent (a mother's other husband), dashed if unproven. */
  showOtherParent?: boolean;
  /** Religion, only where a record shows it: 'record' = stated in a record about them; 'likely' = inferred from a close relative's record */
  religion?: { name: string; strength: 'record' | 'likely'; basis: string };
  /** Set by the build when a living person has been redacted */
  redacted?: boolean;
  /** "Nearby" in the Journey view: a picture of where they were and what it was like, one per chapter year */
  nearby?: NearbyItem[];
}

/** A picture of a place and its time beside one chapter of a person's story, with a few facts and where they come from */
export interface NearbyItem {
  /** The chapter year it goes with */
  year: number;
  title: string;
  text: string;
  /** 'then' = made at the time, 'today' = a modern view, 'still' = the thing itself still stands */
  kind?: 'then' | 'today' | 'still';
  /** A 'place' record: the picture, its caption (title), credit and source page */
  source: string;
  /** Pages the facts come from */
  links?: Array<{ label: string; url: string }>;
}

export interface Union {
  id: string;
  partners: [string, string];
  date?: string;
  place?: string;
  note?: string;
  sources?: string[];
}

export type SourceType =
  | 'census'
  | 'marriage'
  | 'birth'
  | 'death'
  | 'military'
  | 'newspaper'
  | 'land'
  | 'photo'
  /** A picture of a place or its time (an old photo, map or modern view), not a record about the person */
  | 'place'
  | 'profile'
  | 'pioneer'
  | 'tree'
  | 'other';

export interface Source {
  id: string;
  title: string;
  type: SourceType;
  date?: string;
  place?: string;
  /** Path relative to the project root, e.g. images/folder/x.png */
  image: string;
  summary?: string;
  /** Person ids this record is about */
  people: string[];
  /** Optional display crop [x, y, w, h] as fractions of the original image (hides site chrome). The original file is never changed. */
  crop?: [number, number, number, number];
  /** Optional cover patches [x, y, w, h, fill] as fractions of the original; fill is 'left' or 'right' (use the colour just beside the patch) or a hex colour. Hides hint badges. */
  cover?: Array<[number, number, number, number, string]>;
  /** Image shows names of living people: held back from the shared build until cropped */
  containsLiving?: boolean;
  /** Never exported to the shared build */
  private?: boolean;
  /** Who made the picture and its licence, e.g. "Public domain, Wikimedia Commons" */
  credit?: string;
  /** Where the picture came from (its page online) */
  link?: string;
  /** Filled in by the build: web-sized image and thumbnail URLs (relative to site root) */
  src?: string;
  thumb?: string;
  /** Filled in by the build: the picture's main colour (#rrggbb) and width ÷ height, shown as a solid box while it loads */
  color?: string;
  ratio?: number;
}

export interface FamilyData {
  title: string;
  /** Chart starts here when running locally */
  defaultRoot: string;
  /** Chart starts here in the shared build (a deceased person) */
  publicDefaultRoot: string;
  people: Person[];
  unions: Union[];
  sources: Source[];
  /** Settings for the Time River / map / journey views */
  views?: {
    /** Family sides to filter by: the people whose ancestors make up each side */
    /** title: the page title while only this side is shown (Settings, Show), e.g. "Smith Roots"; the family's own title otherwise */
    sides?: Array<{ label: string; roots: string[]; title?: string }>;
    /** The family's welcome note on the About page: its paragraphs, and who signed it. Kept in the data so this repo holds no family text. */
    welcome?: { text: string[]; signedBy?: string };
    /** Home page pictures, by source id. Any a viewer may not see are left out. */
    home?: {
      /** A short strip of family photos under the title */
      photos?: Array<{ source: string; caption: string }>;
      /** A small photo on each "Ways to explore" card, by card: tree, stories, map, river, work, faith */
      cards?: Record<string, string>;
      /** One picture per tour in "Visit where they lived", by tour key (see Places.buildGroups), with a line on why it matters */
      tours?: Record<string, { source: string; caption: string }>;
    };
    /** Family settings for the historic routes on the map, by route name: which side a route belongs to, and relatives shown travelling it */
    /** A route can also be defined here in full (start, end, color, points...), for routes that belong to this family's story */
    routes?: Array<{ name: string; sideIndex?: number; travellers?: { year: number; caption: string; letters: string[] } } & Partial<Omit<import('./routes').MapRoute, 'name' | 'sideIndex'>>>;
  };
  /** The family's own places: a pattern for each town the records mention and its map point (see src/geo.ts) */
  places?: import('./geo').PlaceRule[];
}

/** Places view: a record or web page behind a visit. src / thumb are set when there is a picture this viewer may see. */
export interface GuideEvidence {
  /** The record's id, when the evidence is one of the tree's records */
  id?: string;
  title: string;
  type?: string;
  url?: string;
  summary?: string;
  src?: string;
  thumb?: string;
}

/** One person at a place: one kind of event, one date */
export interface GuideVisit {
  personId: string;
  person: string;
  type: string;
  date?: string;
  placeAsWritten: string[];
  text?: string;
  /** How firm this is, in words */
  status?: string;
  evidence: GuideEvidence[];
}

/** A record whose own place is here */
export interface GuideDoc {
  sourceId: string;
  title: string;
  type?: string;
  date?: string;
  src?: string;
  thumb?: string;
}

/** A photo of the place itself */
export interface GuidePhoto {
  src: string;
  thumb: string;
  shows?: string;
  kind?: string;
}

/** A place family members were, from the data repo's locations.json, already cut to what this viewer may see (by the server) */
export interface GuidePlace {
  id: string;
  name: string;
  /** Two-letter U.S. state, or a country code for places abroad */
  state: string;
  /** address, street, cemetery, site, venue, school (a specific spot) or town, city, county, region, state, ward */
  kind: string;
  /** The id of the larger place this one is in */
  parent?: string;
  lat?: number;
  lon?: number;
  lookFor?: string;
  googleMaps?: string;
  googleMapsIsExact: boolean;
  visits: GuideVisit[];
  documents: GuideDoc[];
  photos: GuidePhoto[];
  /** Theme tags from the data, e.g. 'native-american', for theme tours in the Places view */
  themes?: string[];
  /** A short story per theme tag, e.g. how the place is tied to Native American history */
  themeNotes?: Record<string, string>;
}

export interface TreeData extends Omit<FamilyData, 'publicDefaultRoot'> {
  /** Places to visit, for the Places view */
  locations?: GuidePlace[];
  mode: 'private' | 'public';
  generatedAt: string;
  /** The data repo's commit this tree was built from, shown in Settings as the data build */
  dataBuild?: string;
  /** Which family side this copy of the tree is limited to (a scope id from scopes.json), or 'admin' / absent for the whole tree */
  scope?: string;
}
