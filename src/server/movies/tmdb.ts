import "server-only";
import { isTmdbPath, toFilmMatch, type FilmMatch } from "@/domain/movies/tmdb";

/**
 * TMDB client (D-055). Server-only: the read token never reaches a browser. Only the title someone typed
 * (or a TMDB id) is sent; nothing about residents. Any failure returns empty results, so adding a film
 * always works by hand.
 */
const API = "https://api.themoviedb.org/3";

export function tmdbConfigured(): boolean {
  return (process.env.TMDB_READ_TOKEN ?? "").length > 20;
}

async function get(path: string, params: Record<string, string>): Promise<unknown> {
  const first = await getOnce(path, params);
  // Up to two retries for a dropped connection (seen as ECONNRESET); HTTP errors aren't retried.
  if (first !== RETRY) return first;
  for (let i = 0; i < 2; i++) {
    const next = await getOnce(path, params);
    if (next !== RETRY) return next;
  }
  return null;
}

const RETRY = Symbol("retry");

async function getOnce(path: string, params: Record<string, string>): Promise<unknown> {
  if (!tmdbConfigured()) return null;
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.TMDB_READ_TOKEN}`, Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.warn(`tmdb ${path.split("/")[1]} ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    console.warn(`tmdb ${path.split("/")[1]} failed: ${err.name} ${err.message.slice(0, 120)} ${err.cause?.code ?? ""}`);
    return err.name === "TypeError" ? RETRY : null;
  }
}

/** Up to six matches for a typed title (and optional year), most popular first. */
export async function searchFilms(title: string, year: number | null): Promise<FilmMatch[]> {
  const q = title.trim().slice(0, 120);
  if (!q) return [];
  const data = (await get("/search/movie", {
    query: q,
    include_adult: "false",
    language: "en-US",
    ...(year ? { year: String(year) } : {}),
  })) as { results?: unknown[] } | null;
  return (data?.results ?? [])
    .map((r) => toFilmMatch(r as Parameters<typeof toFilmMatch>[0]))
    .filter((m): m is FilmMatch => m !== null)
    .slice(0, 6);
}

/** One film's canonical record, re-fetched on the server so nothing from a form is trusted. */
export async function filmDetails(tmdbId: number): Promise<FilmMatch | null> {
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;
  const d = (await get(`/movie/${tmdbId}`, { language: "en-US" })) as
    | (Parameters<typeof toFilmMatch>[0] & { genres?: { id: number }[] })
    | null;
  if (!d) return null;
  return toFilmMatch({ ...d, genre_ids: (d.genres ?? []).map((g) => g.id) });
}

/** Other posters and scenes TMDB has for a film, so the household can pick its favourite. */
export async function filmImages(tmdbId: number): Promise<{ posters: string[]; backdrops: string[] }> {
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return { posters: [], backdrops: [] };
  const d = (await get(`/movie/${tmdbId}/images`, { include_image_language: "en,null" })) as {
    posters?: { file_path?: unknown }[];
    backdrops?: { file_path?: unknown }[];
  } | null;
  const paths = (xs: { file_path?: unknown }[] | undefined, n: number) =>
    (xs ?? []).map((x) => x.file_path).filter(isTmdbPath).slice(0, n);
  return { posters: paths(d?.posters, 8), backdrops: paths(d?.backdrops, 6) };
}
