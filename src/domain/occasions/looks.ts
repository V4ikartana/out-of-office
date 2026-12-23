/** The festive looks (D-087): which drawing goes with which day, and how that day is greeted. Pure. */
export interface Look {
  label: string;
  /** Suggests the look from an entry's name. */
  match?: RegExp;
  /** Fits on one line above the resident's name. Without one, Home keeps its usual greeting. */
  greet?: string;
  /** Quiet days: no greeting, no jokes, no movement. */
  quiet?: true;
}

export const LOOKS = {
  newyear: { label: "New Year", match: /^(?!.*(hindu|marathi|tamil|telugu|gujarati|islamic|parsi|\beve\b)).*new year/i, greet: "Happy New Year" },
  sankranti: { label: "Makar Sankranti", match: /sankranti?|pongal|uttarayan|lohri/i, greet: "Happy Sankranti" },
  republic: { label: "Republic Day", match: /republic/i },
  shivratri: { label: "Maha Shivratri", match: /shiv\s?a?ratri/i, quiet: true },
  eidulfitr: { label: "Eid ul-Fitr", match: /fitr|ramz?[ad]+[ad]?n|ramadan|ramzan/i, greet: "Eid Mubarak" },
  holi: { label: "Holi", match: /\bholi\b|dhul[ie]|rang ?panchami/i, greet: "Happy Holi" },
  goodfriday: { label: "Good Friday", match: /good friday/i, quiet: true },
  easter: { label: "Easter", match: /easter/i, greet: "Happy Easter" },
  gudipadwa: { label: "Gudi Padwa", match: /padwa|ugadi/i },
  maharashtra: { label: "Maharashtra Day", match: /maharashtra|labou?r|may day|workers/i },
  bakrieid: { label: "Bakri Eid", match: /bakri?d?|adha|zuha|\beid\b|\bid\b/i, greet: "Eid Mubarak" },
  independence: { label: "Independence Day", match: /independence/i },
  rakshabandhan: { label: "Raksha Bandhan", match: /raksha|rakhi/i, greet: "Happy Rakhi" },
  janmashtami: { label: "Janmashtami", match: /janma?\s?ashtami|dahi\s?handi|gokul/i },
  ganesh: { label: "Ganesh Chaturthi", match: /ganesh|ganpati|vinayak/i },
  onam: { label: "Onam", match: /onam/i, greet: "Happy Onam" },
  gandhi: { label: "Gandhi Jayanti", match: /gandhi/i, quiet: true },
  dussehra: { label: "Dussehra", match: /duss?eh?ra|dasara|vijaya?\s?dash?ami/i, greet: "Happy Dussehra" },
  diwali: { label: "Diwali", match: /diwali|deep?a?vali|laxmi pu?ja|lakshmi pu?ja/i, greet: "Happy Diwali" },
  bhaidooj: { label: "Bhai Dooj", match: /bhai\s?d(oo|u)j|bhau\s?beej/i, greet: "Happy Bhai Dooj" },
  gurpurab: { label: "Guru Nanak Jayanti", match: /nanak|gur\s?pura?b/i, greet: "Happy Gurpurab" },
  christmas: { label: "Christmas", match: /christmas|x-?mas/i, greet: "Merry Christmas" },
  newyearseve: { label: "New Year's Eve", match: /new year.{0,3}\s?eve\b|31st night/i },
  dayoff: { label: "Plain day off" },
  festival: { label: "Any festival" },
} as const satisfies Record<string, Look>;

export type LookKey = keyof typeof LOOKS;
export const LOOK_KEYS = Object.keys(LOOKS) as LookKey[];
export const lookOf = (key: string): Look => (LOOKS as Record<string, Look>)[key] ?? LOOKS.festival;

/** Unknown looks fall back to a plain one, so an old phone or a removed drawing never breaks Home. */
export function safeLook(key: string, officeClosed: boolean): LookKey {
  return Object.hasOwn(LOOKS, key) ? (key as LookKey) : officeClosed ? "dayoff" : "festival";
}

export function suggestLook(name: string, officeClosed: boolean): LookKey {
  return LOOK_KEYS.find((k) => lookOf(k).match?.test(name)) ?? (officeClosed ? "dayoff" : "festival");
}
