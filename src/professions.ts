/**
 * Turns the free-text "occupation" facts in family.json into a short profession label and a broader group,
 * so similar jobs (grocery clerk, bank clerk, railroad clerk...) can be counted together.
 * To teach it a new job, add a rule here; the first matching rule wins.
 */
import type { Life } from './timeline';
import { yearNum } from './timeline';

export const GROUP_COLORS: Record<string, string> = {
  'Law & government': '#3a4aa8',
  'Clerical & office': '#2f6f8f',
  'Finance & banking': '#8a6d1f',
  'Teaching & music': '#7a4a8a',
  'Farming & land': '#6f7f2a',
  'Trades & making': '#b45309',
  'Merchants & food': '#c0407a',
  'Sea, rail & timber': '#0f7f7f',
  Science: '#a33a3a',
  'Care & health': '#4a8a4a',
  Military: '#5a6b8a',
  'Frontier & trail work': '#8a5a3a',
  Other: '#667085',
};

const RULES: Array<[label: string, group: string, test: RegExp]> = [
  ['Marine', 'Military', /marine corps|\bmarine\b/i],
  ['Navy', 'Military', /navy/i],
  ['Interpreter', 'Frontier & trail work', /interpreter/i],
  ['Cattle driver', 'Frontier & trail work', /cattle/i],
  ['Census clerk', 'Clerical & office', /census (clerk|worker|enumerator)/i],
  ['Public official', 'Law & government', /public official/i],
  ['Harbor commission employee', 'Law & government', /harbor commission/i],
  ['Dairy farm hand', 'Farming & land', /dairy/i],
  ['Bookkeeper', 'Clerical & office', /bookkeeper/i],
  ['Nurse', 'Care & health', /\bnurse/i],
  ['Lawyer', 'Law & government', /lawyer|\bbar\b|law practice|attorney|court commissioner/i],
  ['Constable / police', 'Law & government', /constable|police/i],
  ['Court officer', 'Law & government', /sergeant-at-arms|crier of the court/i],
  ['Alderman', 'Law & government', /alderman/i],
  ['Banker', 'Finance & banking', /banker/i],
  ['Bank president', 'Finance & banking', /bank president|president of the .*(bank|company)/i],
  ['Stock Exchange treasurer', 'Finance & banking', /stock exchange/i],
  ['Stockbroker', 'Finance & banking', /stockbroker|brokerage/i],
  ['Bank secretary', 'Finance & banking', /bank secretary/i],
  ['Bank clerk', 'Finance & banking', /bank clerk/i],
  ['Clearing House worker', 'Finance & banking', /clearing house/i],
  ['Grocery clerk', 'Clerical & office', /clerk in a grocery|grocery/i],
  ['Railroad clerk', 'Clerical & office', /railroad clerk/i],
  ['Steamboat clerk', 'Clerical & office', /steamboat clerk/i],
  ['Office clerk', 'Clerical & office', /clerk|secretary/i],
  ['Music teacher', 'Teaching & music', /music teacher/i],
  ['Musician', 'Teaching & music', /musician/i],
  ['Teacher', 'Teaching & music', /teach/i],
  ['Farm laborer', 'Farming & land', /laborer/i],
  ['Farmer', 'Farming & land', /farmer|ackersmann/i],
  ['Brewer', 'Trades & making', /brewer/i],
  ['Shoemaker / shoe dealer', 'Trades & making', /shoe/i],
  ['Boiler maker', 'Trades & making', /boiler/i],
  ['Weaver', 'Trades & making', /weaver/i],
  ['Tailor', 'Trades & making', /tailor/i],
  ['Dressmaker', 'Trades & making', /dressmaker/i],
  ['Wagon-builder', 'Trades & making', /wagon|wagner/i],
  ['Shochet (ritual slaughterer)', 'Merchants & food', /shochet|ritual slaughter/i],
  ['Food stand owner', 'Merchants & food', /tamale|drive-in|stand/i],
  ['Innkeeper', 'Merchants & food', /innkeeper/i],
  ['Merchant', 'Merchants & food', /merchan|store|shop/i],
  ['Seaman', 'Sea, rail & timber', /seaman|sailor/i],
  ['Timber man', 'Sea, rail & timber', /timber/i],
  ['Mine operator', 'Trades & making', /mine operator|work mines/i],
  ['Chemist', 'Science', /chemist/i],
];

export interface Work {
  life: Life;
  label: string;
  group: string;
  start: number;
  end: number;
  /** No date on the record, so placed at an assumed working age */
  est: boolean;
  text: string;
  /** Read into the records rather than stated as a job */
  inferred: boolean;
  strength?: 'likely' | 'possible';
  basis?: string;
  /** Documents (source ids) that state this job, so it can be proved */
  sources: string[];
}

export function classify(text: string): { label: string; group: string } {
  const r = RULES.find((x) => x[2].test(text));
  return r ? { label: r[0], group: r[1] } : { label: 'Other work', group: 'Other' };
}

/** One entry per person per profession, with the years that profession is recorded. */
export function buildWork(lives: Life[]): Work[] {
  const out = new Map<string, Work>();
  for (const l of lives) {
    for (const f of l.person.facts ?? []) {
      if (f.type !== 'occupation') continue;
      const { label, group } = classify(f.text);
      const years = [...(f.date ?? '').matchAll(/\d{4}/g)].map((m) => Number(m[0]));
      const est = years.length === 0;
      const a = est ? l.start + 25 : Math.min(...years);
      const z = est ? l.start + 25 : Math.max(...years);
      const key = `${l.person.id}|${label}`;
      const prev = out.get(key);
      const inferred = !!f.inferred;
      const docs = inferred ? [] : (f.sources ?? []);
      if (prev) {
        for (const s of docs) if (!prev.sources.includes(s)) prev.sources.push(s);
        prev.start = Math.min(prev.start, a);
        prev.end = Math.max(prev.end, z);
        prev.est = prev.est && est;
        // A job stated in a record beats the same job inferred.
        if (prev.inferred && !inferred) {
          prev.inferred = false;
          prev.strength = undefined;
          prev.basis = undefined;
        }
      } else out.set(key, { life: l, label, group, start: a, end: z, est, text: f.text, inferred, strength: f.strength, basis: f.basis, sources: [...docs] });
    }
  }
  return [...out.values()];
}

export { yearNum };
