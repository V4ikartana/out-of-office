"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildMovie } from "@/domain/movies";
import { istInstant } from "@/domain/polls";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { filmDetails, filmImages, tmdbConfigured } from "@/server/movies/tmdb";

const id = z.uuid();
const text = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").slice(0, max);

export async function addMovie(form: FormData): Promise<void> {
  const me = await requireMember();
  const built = buildMovie(
    {
      title: text(form, "title", 300),
      year: text(form, "year", 6),
      genres: form.getAll("genre").map(String).slice(0, 10),
      whereToWatch: text(form, "whereToWatch", 200),
    },
    { thisYear: new Date().getUTCFullYear() },
  );
  if (!built.ok) redirect(`/household/movies?error=${built.field}#add`);
  const m = (built as Extract<typeof built, { ok: true }>).movie;
  // With TMDB set up, ask which film they meant before saving (D-055). "Add as typed" skips this.
  if (tmdbConfigured() && !form.get("asTyped")) {
    const q = new URLSearchParams({ pick: m.title });
    if (m.year) q.set("y", String(m.year));
    if (m.whereToWatch) q.set("w", m.whereToWatch);
    for (const g of m.genres) q.append("g", g);
    redirect(`/household/movies?${q.toString()}#pick`);
  }
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("add_movie", {
    p_household: me.householdId,
    p_title: m.title,
    p_year: m.year,
    p_genres: m.genres,
    p_where: m.whereToWatch,
  });
  redirect(`/household/movies?${error ? "error=failed" : "added=1"}`);
}

export async function setMovieStatus(form: FormData): Promise<void> {
  await requireMember();
  const m = id.safeParse(form.get("movieId"));
  const status = z.enum(["suggested", "watched", "removed"]).safeParse(form.get("status"));
  if (!m.success || !status.success) redirect("/household/movies");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_movie_status", { p_id: m.data, p_status: status.data });
  redirect(`/household/movies${error ? "?error=failed" : ""}`);
}

export async function rateMovie(form: FormData): Promise<void> {
  await requireMember();
  const m = id.safeParse(form.get("movieId"));
  const stars = z.coerce.number().int().min(0).max(5).safeParse(form.get("stars"));
  if (!m.success || !stars.success) redirect("/household/movies");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("rate_movie", { p_id: m.data, p_stars: stars.data === 0 ? null : stars.data });
  redirect(`/household/movies${error ? "?error=failed" : "?rated=1"}#watched`);
}

/** A movie-night poll over films from the watchlist. Confirming the winner later puts it on the calendar. */
export async function planMovieNight(form: FormData): Promise<void> {
  const me = await requireMember();
  const films = form.getAll("movie").map(String).filter((v) => id.safeParse(v).success).slice(0, 8);
  if (films.length < 2) redirect("/household/movies?error=films#plan");
  const nightAt = istInstant(text(form, "date", 10), text(form, "time", 5));
  if (!nightAt) redirect("/household/movies?error=night#plan");
  const hours = z.coerce.number().int().min(1).max(720).safeParse(form.get("hours"));
  const deadline = new Date(Math.min(Date.now() + (hours.success ? hours.data : 24) * 3_600_000, new Date(nightAt).getTime()));
  if (deadline.getTime() < Date.now() + 3_600_000) redirect("/household/movies?error=soon#plan");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_poll", {
    p_household: me.householdId,
    p_question: "Which film for movie night?",
    p_type: form.get("multi") ? "multi_choice" : "single_choice",
    p_options: [],
    p_deadline: deadline.toISOString(),
    p_show_results: "after_vote",
    p_movie_ids: films,
    p_night_at: nightAt,
  });
  if (error) redirect("/household/movies?error=failed#plan");
  redirect(`/household/polls/${data as string}`);
}

/** Adds the film someone picked from TMDB's matches. Title, year, genres and pictures are re-fetched here. */
export async function addPickedMovie(form: FormData): Promise<void> {
  const me = await requireMember();
  const tmdbId = z.coerce.number().int().positive().safeParse(form.get("tmdbId"));
  if (!tmdbId.success) redirect("/household/movies?error=failed#add");
  const film = await filmDetails(tmdbId.data);
  if (!film) redirect("/household/movies?error=tmdb#add");
  const where = buildMovie(
    { title: film.title, year: film.year ? String(film.year) : "", genres: film.genres, whereToWatch: text(form, "whereToWatch", 200) },
    { thisYear: new Date().getUTCFullYear() },
  );
  if (!where.ok) redirect(`/household/movies?error=${where.field}#add`);
  const m = (where as Extract<typeof where, { ok: true }>).movie;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("add_movie", {
    p_household: me.householdId,
    p_title: m.title,
    p_year: m.year,
    p_genres: m.genres,
    p_where: m.whereToWatch,
  });
  if (error) redirect("/household/movies?error=failed");
  await supabase.rpc("set_movie_artwork", {
    p_id: data as string,
    p_tmdb_id: film.tmdbId,
    p_poster: film.posterPath,
    p_backdrop: film.backdropPath,
    p_artwork: "poster",
  });
  redirect("/household/movies?added=1");
}

/** Changes which picture a film shows: a poster, a scene, or none. Paths must be TMDB's own for that film. */
export async function setMovieArtwork(form: FormData): Promise<void> {
  await requireMember();
  const m = id.safeParse(form.get("movieId"));
  const kind = z.enum(["poster", "backdrop", "none"]).safeParse(form.get("kind"));
  if (!m.success || !kind.success) redirect("/household/movies");
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase
    .from("movies")
    .select("tmdb_id, poster_path, backdrop_path")
    .eq("id", m.data)
    .maybeSingle();
  if (!row) redirect("/household/movies?error=failed");
  let poster = (row.poster_path as string | null) ?? null;
  let backdrop = (row.backdrop_path as string | null) ?? null;
  const tmdbId = (row.tmdb_id as number | null) ?? null;
  const path = String(form.get("path") ?? "");
  if (path && tmdbId && kind.data !== "none") {
    const imgs = await filmImages(tmdbId);
    const allowed = kind.data === "poster" ? imgs.posters : imgs.backdrops;
    if (!allowed.includes(path)) redirect(`/household/movies?error=tmdb&art=${m.data}#art`);
    if (kind.data === "poster") poster = path;
    else backdrop = path;
  }
  const { error } = await supabase.rpc("set_movie_artwork", {
    p_id: m.data,
    p_tmdb_id: tmdbId,
    p_poster: poster,
    p_backdrop: backdrop,
    p_artwork: kind.data,
  });
  redirect(`/household/movies?${error ? "error=failed" : "pictured=1"}`);
}

/** Vote from the Downtime screen (D-057); same rules as the poll page. */
export async function voteMovieNight(form: FormData): Promise<void> {
  await requireMember();
  const p = id.safeParse(form.get("pollId"));
  if (!p.success) redirect("/household/movies");
  const choices = form.getAll("choice").map((c) => Number(c)).filter((n) => Number.isInteger(n));
  if (choices.length === 0) redirect("/household/movies?error=pick#vote");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("vote_poll", { p_poll: p.data, p_choices: choices, p_comment: null });
  redirect(`/household/movies?${error ? (/closed/.test(error.message) ? "error=closed" : "error=failed") : "voted=1"}#vote`);
}

/** "I'm in" / "Can't make it" / take it back. Only you see your answer (D-057). */
export async function rsvpMovieNight(form: FormData): Promise<void> {
  await requireMember();
  const e = id.safeParse(form.get("eventId"));
  if (!e.success) redirect("/household/movies");
  const v = form.get("going");
  const going = v === "yes" ? true : v === "no" ? false : null;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_movie_night_rsvp", { p_event: e.data, p_going: going });
  redirect(`/household/movies?${error ? "error=failed" : "rsvp=1"}#whos-in`);
}
