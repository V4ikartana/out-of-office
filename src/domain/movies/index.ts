/**
 * Movies (BR-FUN-01, FSD §6.11). Pure. User-entered titles only (no metadata provider, OD-17), and
 * no links anywhere, so nothing here can point at a pirated copy (AC2).
 */
export const GENRES = [
  { genre: "action", label: "Action" },
  { genre: "comedy", label: "Comedy" },
  { genre: "drama", label: "Drama" },
  { genre: "thriller", label: "Thriller" },
  { genre: "horror", label: "Horror" },
  { genre: "romance", label: "Romance" },
  { genre: "scifi", label: "Sci-fi" },
  { genre: "animation", label: "Animation" },
  { genre: "documentary", label: "Documentary" },
  { genre: "other", label: "Other" },
] as const;
export type Genre = (typeof GENRES)[number]["genre"];
export const genreLabel = (g: string) => GENRES.find((x) => x.genre === g)?.label ?? g;

/** Same rule as the database check: a scheme, www., or a domain followed by a path. */
export function containsLink(text: string): boolean {
  return /(https?:|ftp:|www\.|[a-z0-9-]+\.[a-z]{2,}\/)/i.test(text);
}

export interface MovieDraft {
  title: string;
  year: number | null;
  genres: Genre[];
  whereToWatch: string | null;
}

export function buildMovie(
  input: { title: string; year: string; genres: string[]; whereToWatch: string },
  { thisYear }: { thisYear: number },
): { ok: true; movie: MovieDraft } | { ok: false; field: "title" | "year" | "genres" | "whereToWatch"; message: string } {
  const title = input.title.trim();
  if (title.length < 1 || title.length > 120) return { ok: false, field: "title", message: "Give the title, up to 120 characters." };
  if (containsLink(title)) return { ok: false, field: "title", message: "No links, please. Just the title." };
  let year: number | null = null;
  if (input.year.trim()) {
    year = Number(input.year.trim());
    if (!Number.isInteger(year) || year < 1888 || year > thisYear + 2) return { ok: false, field: "year", message: `Enter a year from 1888 to ${thisYear + 2}.` };
  }
  const genres = [...new Set(input.genres)];
  if (genres.length > 5 || genres.some((g) => !GENRES.some((x) => x.genre === g)))
    return { ok: false, field: "genres", message: "Choose up to 5 genres from the list." };
  const where = input.whereToWatch.trim();
  if (where.length > 80) return { ok: false, field: "whereToWatch", message: "Keep it under 80 characters." };
  if (containsLink(where)) return { ok: false, field: "whereToWatch", message: "No links, please. Name the service instead." };
  return { ok: true, movie: { title, year, genres: genres as Genre[], whereToWatch: where || null } };
}

/** The household view of ratings: an average and a count, never who gave what. */
export function ratingSummary(stars: readonly number[]): { average: string | null; count: number } {
  if (stars.length === 0) return { average: null, count: 0 };
  return { average: (stars.reduce((n, s) => n + s, 0) / stars.length).toFixed(1), count: stars.length };
}
