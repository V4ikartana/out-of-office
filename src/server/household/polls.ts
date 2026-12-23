import "server-only";
import { cache } from "react";
import type { Genre } from "@/domain/movies";
import type { Artwork } from "@/domain/movies/tmdb";
import type { PollStatus, PollType, ShowResults } from "@/domain/polls";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Polls and movies. RLS shows others' votes only once the poll allows it, and only your own film ratings. */

export interface Poll {
  id: string;
  question: string;
  type: PollType;
  options: string[];
  deadline: string;
  showResults: ShowResults;
  eligible: string[];
  status: PollStatus;
  movieIds: string[] | null;
  nightAt: string | null;
  eventId: string | null;
  /** Set when the poll is about one meal (D-063). */
  mealDate: string | null;
  meal: "breakfast" | "lunch" | "dinner" | null;
  mealAppliedAt: string | null;
  createdBy: string;
  createdAt: string;
  /** Only the votes you're allowed to see: yours, and others' once results show. */
  votes: { userId: string; choices: number[]; comment: string | null }[];
}

export const householdPolls = cache(async (householdId: string): Promise<Poll[]> => {
  const supabase = await createSupabaseServerClient();
  const [polls, votes] = await Promise.all([
    supabase
      .from("polls")
      .select("id, question, type, options, deadline, show_results, eligible, status, movie_ids, night_at, event_id, meal_date, meal, meal_applied_at, created_by, created_at")
      .eq("household_id", householdId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("poll_votes").select("poll_id, user_id, choices, comment").eq("household_id", householdId),
  ]);
  if (polls.error) throw new Error(`Could not load polls: ${polls.error.message}`);
  if (votes.error) throw new Error(`Could not load poll votes: ${votes.error.message}`);
  return (polls.data ?? []).map((p) => ({
    id: p.id as string,
    question: p.question as string,
    type: p.type as PollType,
    options: p.options as string[],
    deadline: p.deadline as string,
    showResults: p.show_results as ShowResults,
    eligible: p.eligible as string[],
    status: p.status as PollStatus,
    movieIds: (p.movie_ids as string[] | null) ?? null,
    nightAt: (p.night_at as string | null) ?? null,
    eventId: (p.event_id as string | null) ?? null,
    mealDate: (p.meal_date as string | null) ?? null,
    meal: (p.meal as Poll["meal"]) ?? null,
    mealAppliedAt: (p.meal_applied_at as string | null) ?? null,
    createdBy: p.created_by as string,
    createdAt: p.created_at as string,
    votes: (votes.data ?? [])
      .filter((v) => v.poll_id === p.id)
      .map((v) => ({ userId: v.user_id as string, choices: v.choices as number[], comment: (v.comment as string | null) ?? null })),
  }));
});

export interface Movie {
  id: string;
  title: string;
  year: number | null;
  genres: Genre[];
  whereToWatch: string | null;
  status: "suggested" | "watched" | "removed";
  watchedOn: string | null;
  myStars: number | null;
  average: string | null;
  ratings: number;
  tmdbId: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  artwork: Artwork;
}

export const householdMovies = cache(async (householdId: string, userId: string): Promise<Movie[]> => {
  const supabase = await createSupabaseServerClient();
  const [movies, mine, summary] = await Promise.all([
    supabase
      .from("movies")
      .select("id, title, year, genres, where_to_watch, status, watched_on, tmdb_id, poster_path, backdrop_path, artwork")
      .eq("household_id", householdId)
      .order("created_at"),
    supabase.from("movie_ratings").select("movie_id, stars").eq("household_id", householdId).eq("user_id", userId),
    supabase.rpc("movie_rating_summary", { p_household: householdId }),
  ]);
  if (movies.error) throw new Error(`Could not load films: ${movies.error.message}`);
  if (mine.error) throw new Error(`Could not load your ratings: ${mine.error.message}`);
  if (summary.error) throw new Error(`Could not load ratings: ${summary.error.message}`);
  const sums = (summary.data ?? []) as { movie_id: string; average: number | string; ratings: number }[];
  return (movies.data ?? []).map((m) => {
    const s = sums.find((x) => x.movie_id === m.id);
    return {
      id: m.id as string,
      title: m.title as string,
      year: (m.year as number | null) ?? null,
      genres: (m.genres as Genre[]) ?? [],
      whereToWatch: (m.where_to_watch as string | null) ?? null,
      status: m.status as Movie["status"],
      watchedOn: (m.watched_on as string | null) ?? null,
      myStars: ((mine.data ?? []).find((r) => r.movie_id === m.id)?.stars as number | undefined) ?? null,
      average: s ? Number(s.average).toFixed(1) : null,
      ratings: s ? Number(s.ratings) : 0,
      tmdbId: (m.tmdb_id as number | null) ?? null,
      posterPath: (m.poster_path as string | null) ?? null,
      backdropPath: (m.backdrop_path as string | null) ?? null,
      artwork: ((m.artwork as Artwork | null) ?? "poster"),
    };
  });
});

/** "Who's in" for a movie night (D-057): household counts, and only your own answer. */
export async function movieNightRsvp(eventId: string, userId: string) {
  const supabase = await createSupabaseServerClient();
  const [counts, mine] = await Promise.all([
    supabase.rpc("movie_night_counts", { p_event: eventId }),
    supabase.from("movie_night_rsvps").select("going").eq("event_id", eventId).eq("user_id", userId).maybeSingle(),
  ]);
  if (counts.error) throw new Error(`Could not load who's in: ${counts.error.message}`);
  const row = (counts.data as { going: number; not_going: number; residents: number }[])[0] ?? { going: 0, not_going: 0, residents: 0 };
  return { going: row.going, notGoing: row.not_going, residents: row.residents, mine: (mine.data?.going as boolean | undefined) ?? null };
}
