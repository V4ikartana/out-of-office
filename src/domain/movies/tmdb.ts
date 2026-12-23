/**
 * Film artwork from TMDB (D-055). Pure. Only TMDB CDN *paths* are ever stored or rendered, never URLs,
 * so a film's picture can only come from TMDB's image server. Same rule as the database check (0034).
 */
import type { Genre } from "./index";

export type Artwork = "poster" | "backdrop" | "none";

export function isTmdbPath(p: unknown): p is string {
  return typeof p === "string" && /^\/[A-Za-z0-9_-]{1,64}\.(jpg|png)$/.test(p);
}

/** Sizes TMDB serves. Posters are 2:3, backdrops 16:9. */
export function tmdbImage(path: string, size: "w185" | "w342" | "w500" | "w780" | "w1280"): string | null {
  // Served through our own poster route (some networks block TMDB's image server).
  return isTmdbPath(path) ? `/api/poster/${size}${path}` : null;
}

const GENRE_IDS: Record<number, Genre> = {
  28: "action", 12: "action", 10752: "action", 37: "action",
  35: "comedy", 10751: "comedy",
  18: "drama", 36: "drama", 10402: "drama",
  53: "thriller", 80: "thriller", 9648: "thriller",
  27: "horror",
  10749: "romance",
  878: "scifi", 14: "scifi",
  16: "animation",
  99: "documentary",
};

/** TMDB genre ids to ours, distinct, at most five, in TMDB's order. */
export function genresFromTmdb(ids: readonly number[]): Genre[] {
  const out: Genre[] = [];
  for (const id of ids) {
    const g = GENRE_IDS[id];
    if (g && !out.includes(g)) out.push(g);
  }
  return out.slice(0, 5);
}

export interface FilmMatch {
  tmdbId: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  genres: Genre[];
}

interface RawResult {
  id?: unknown;
  title?: unknown;
  release_date?: unknown;
  poster_path?: unknown;
  backdrop_path?: unknown;
  genre_ids?: unknown;
  adult?: unknown;
}

/** Cleans one TMDB movie record; null if it isn't usable. Titles are clipped and stripped of links. */
export function toFilmMatch(r: RawResult): FilmMatch | null {
  if (typeof r.id !== "number" || !Number.isInteger(r.id) || r.id <= 0) return null;
  if (r.adult === true) return null;
  const title = typeof r.title === "string" ? r.title.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (!title || /(https?:|ftp:|www\.|[a-z0-9-]+\.[a-z]{2,}\/)/i.test(title)) return null;
  const y = typeof r.release_date === "string" ? Number(r.release_date.slice(0, 4)) : NaN;
  return {
    tmdbId: r.id,
    title,
    year: Number.isInteger(y) && y >= 1888 && y <= 2200 ? y : null,
    posterPath: isTmdbPath(r.poster_path) ? r.poster_path : null,
    backdropPath: isTmdbPath(r.backdrop_path) ? r.backdrop_path : null,
    genres: Array.isArray(r.genre_ids) ? genresFromTmdb(r.genre_ids.filter((n): n is number => typeof n === "number")) : [],
  };
}

/** The picture to show for a film, honouring the household's choice, with a sensible fallback. */
export function filmPicture(
  m: { artwork: Artwork; posterPath: string | null; backdropPath: string | null },
  want: "card" | "hero",
): { kind: "poster" | "backdrop"; path: string } | null {
  if (m.artwork === "none") return null;
  // Wide spaces always prefer the household's chosen scene; a poster cropped wide shows mostly sky.
  if (want === "hero") {
    if (m.backdropPath) return { kind: "backdrop", path: m.backdropPath };
    return m.posterPath ? { kind: "poster", path: m.posterPath } : null;
  }
  if (m.artwork === "backdrop" && m.backdropPath) return { kind: "backdrop", path: m.backdropPath };
  if (m.posterPath) return { kind: "poster", path: m.posterPath };
  return m.backdropPath ? { kind: "backdrop", path: m.backdropPath } : null;
}

/** The film a poll currently favours, only from votes the viewer is allowed to see. */
export function leadingFilm(counts: readonly number[], visibleVotes: number): number | null {
  if (visibleVotes < 1) return null;
  const top = Math.max(0, ...counts);
  if (top === 0) return null;
  const at = counts.flatMap((c, i) => (c === top ? [i] : []));
  return at.length === 1 ? at[0] : null;
}
