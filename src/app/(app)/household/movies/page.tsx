import Link from "next/link";
import { RoomList } from "@/components/flat/room-list";
import { ROOM_LISTS } from "@/domain/flat/lists";
import { EmptyNote } from "@/components/fun/bits";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { WhoIsAway } from "@/components/away/cards";
import { HeroHeader } from "@/components/shell/page";
import { HOME_COPY, PAGE_LABELS } from "@/lib/copy";
import { GENRES, genreLabel } from "@/domain/movies";
import { pollState } from "@/domain/polls";
import { leadingFilm, tmdbImage } from "@/domain/movies/tmdb";
import { FeatureBackdrop, FilmPoster, TmdbCredit } from "@/components/movies/film-art";
import { Carousel } from "@/components/movies/carousel";
import { nightLabel, nightWhen, timeLeft, visibleTally } from "@/domain/movies/downtime";
import { Pill } from "@/components/fun/bits";
import { calendarEvents } from "@/server/household/meals";
import { filmImages, searchFilms, tmdbConfigured } from "@/server/movies/tmdb";
import { addDays, formatBusinessDate, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { householdMovies, householdPolls, movieNightRsvp, type Movie } from "@/server/household/polls";
import { Banner, Loading, chipClass, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { addMovie, addPickedMovie, planMovieNight, rateMovie, rsvpMovieNight, setMovieArtwork, setMovieStatus, voteMovieNight } from "./actions";

export const metadata = { title: "Movies" };

const ERRORS: Record<string, string> = {
  title: "Give the title, up to 120 characters, with no links.",
  year: "Enter a year from 1888 to two years from now.",
  genres: "Choose up to 5 genres.",
  whereToWatch: "Name the service in under 80 characters. No links, please.",
  films: "Pick at least two films from the watchlist.",
  night: "Choose the date and time of movie night.",
  soon: "Movie night is too soon to vote on. Pick a later time.",
  failed: "That didn't save. Please try again.",
  pick: "Pick a film first.",
  closed: "That vote has closed.",
  tmdb: "Couldn't reach the film database just now. You can still add the film as typed.",
};

export default function MoviesPage(props: PageProps<"/household/movies">) {
  if (!flags.movies()) notFound();
  return (
    <>
      <HeroHeader label={PAGE_LABELS.movies} tagline={HOME_COPY.moviesTagline}>
        <p className="text-muted">A shared watchlist and movie nights, posters included. No piracy links, ever.</p>
      </HeroHeader>
      <Suspense fallback={<Loading tall />}>
        <Movies searchParams={props.searchParams} />
      </Suspense>
      <RoomList label="Also in Downtime" items={ROOM_LISTS.downtime} />
      <p className="joke flex items-center gap-3 py-2 text-center text-sm text-accent-text italic">
        <span aria-hidden="true" className="h-0.5 flex-1 rounded bg-accent/60" />
        {HOME_COPY.moviesFooter}
        <span aria-hidden="true" className="h-0.5 flex-1 rounded bg-accent/60" />
      </p>
    </>
  );
}

async function Movies({ searchParams }: { searchParams: PageProps<"/household/movies">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const [movies, polls] = await Promise.all([householdMovies(me.householdId, me.userId), householdPolls(me.householdId)]);
  const now = new Date();
  const today = istToday(now);
  const list = movies.filter((m) => m.status === "suggested");
  const watched = movies.filter((m) => m.status === "watched");
  const nights = polls.filter((p) => p.movieIds && pollState(p, now) !== "cancelled" && !p.eventId).slice(0, 3);
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const pick =
    typeof sp.pick === "string" && tmdbConfigured()
      ? {
          title: sp.pick.slice(0, 120),
          year: typeof sp.y === "string" && /^\d{4}$/.test(sp.y) ? Number(sp.y) : null,
          where: typeof sp.w === "string" ? sp.w.slice(0, 80) : "",
          genres: ([] as string[]).concat(sp.g ?? []).slice(0, 5),
        }
      : null;
  const artFilm = typeof sp.art === "string" ? list.find((m) => m.id === sp.art && m.tmdbId) ?? null : null;
  const feature = await upcomingFeature(me.householdId, polls, movies, now, today);
  const voteOn = nights.find((p) => pollState(p, now) === "open" && p.eligible.includes(me.userId)) ?? null;
  return (
    <>
      {sp.added ? <Banner>Added to the watchlist.</Banner> : null}
      {sp.pictured ? <Banner>Picture updated.</Banner> : null}
      {sp.voted ? <Banner>Vote cast. Democracy, but with popcorn.</Banner> : null}
      {sp.rsvp ? <Banner>Saved. Only you see your answer; everyone sees the count.</Banner> : null}
      {sp.rated ? <Banner>Rating saved. Only you see your stars; everyone sees the average.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}

      {feature ? <p className="-mt-2"><Pill tone="lime">▶ {nightLabel(feature.startsAt, now)}</Pill></p> : null}
      <NowShowing feature={feature} nights={nights} movies={movies} list={list} />
      {voteOn ? <VoteCard poll={voteOn} me={me.userId} now={now} /> : null}
      {feature ? (
        <Suspense fallback={<Loading />}>
          <WhosIn eventId={feature.eventId} me={me.userId} />
        </Suspense>
      ) : null}
      {nights
        .filter((p) => p.id !== voteOn?.id)
        .map((p) => {
          const state = pollState(p, now);
          return (
            <Link key={p.id} href={`/household/polls/${p.id}`} className="card flex items-center justify-between gap-2 rounded-2xl p-4">
              <span className="font-semibold">Movie night{p.nightAt ? `, ${nightWhen(p.nightAt)}` : ""}</span>
              <Pill tone={state === "open" ? "gold" : "lime"}>{state === "open" ? "Voting open" : "Confirm the film →"}</Pill>
            </Link>
          );
        })}

      {pick ? <PickFilm pick={pick} /> : null}
      {artFilm ? <ArtChooser film={artFilm} /> : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold tracking-tight">Watchlist</h2>
        {list.length === 0 ? <EmptyNote emoji="🍿" title="Nothing on the list yet." joke="The backlog is empty. First time for everything." /> : null}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {list.map((m) => (
            <li key={m.id} className="flex flex-col gap-2">
              <FilmPoster film={m} />
              <Title m={m} />
              <div className="flex flex-wrap gap-1.5">
                <StatusButton id={m.id} status="watched" label="Watched" />
                <StatusButton id={m.id} status="removed" label="Remove" />
                {m.tmdbId ? (
                  <Link href={`/household/movies?art=${m.id}#art`} className={tiny}>
                    Picture
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {list.length >= 2 ? (
        <details id="plan" className="card rounded-3xl p-4">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">Plan a movie night</summary>
          <form action={planMovieNight} className="mt-3 flex flex-col gap-3">
            <Suspense fallback={null}>
              <WhoIsAway />
            </Suspense>
            <fieldset className="flex flex-col gap-1">
              <legend className="text-sm">Films to vote on (2 to 8)</legend>
              {list.slice(0, 20).map((m) => (
                <label key={m.id} className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" name="movie" value={m.id} className="size-5" />
                  <FilmPoster film={m} className="w-8 shrink-0 rounded-md" />
                  {m.title}
                </label>
              ))}
            </fieldset>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-sm">
                Night
                <input type="date" name="date" required min={today} max={addDays(today, 90)} defaultValue={addDays(today, 3)} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Time
                <input type="time" name="time" required defaultValue="20:30" className={inputClass} />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              Voting closes after
              <select name="hours" defaultValue="24" className={inputClass}>
                <option value="6">6 hours</option>
                <option value="24">1 day</option>
                <option value="48">2 days</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="multi" value="1" className="size-5" />
              Let people pick more than one
            </label>
            <button className={primaryButton}>Start the vote</button>
          </form>
        </details>
      ) : null}

      <details id="add" className="card rounded-3xl p-4" open={!!error && ["title", "year", "genres", "whereToWatch"].includes(String(sp.error))}>
        <summary className="min-h-11 cursor-pointer content-center font-semibold">Add a film</summary>
        <form action={addMovie} className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Title
            <input name="title" required maxLength={120} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Year (optional)
            <input name="year" inputMode="numeric" maxLength={4} className={inputClass} />
          </label>
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-1 text-sm">Genres (up to 5)</legend>
            {GENRES.map((g) => (
              <label key={g.genre} className={chipClass}>
                <input type="checkbox" name="genre" value={g.genre} className="sr-only" />
                {g.label}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            Where to watch (optional, no links)
            <input name="whereToWatch" maxLength={80} className={inputClass} placeholder="Name of the service" />
          </label>
          <button className={secondaryButton}>Add to the watchlist</button>
        </form>
      </details>

      {watched.length ? (
        <section id="watched" className="flex flex-col gap-2">
          <h2 className="font-semibold">Watched</h2>
          <ul className="flex flex-col gap-2">
            {watched.map((m) => (
              <li key={m.id} className="card flex gap-3 rounded-2xl p-4">
                <FilmPoster film={m} className="w-16 shrink-0" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Title m={m} />
                <p className="text-xs text-muted">
                  {m.watchedOn ? `Watched ${formatBusinessDate(m.watchedOn)} · ` : ""}
                  {m.average ? `House average ${m.average}★ from ${m.ratings} ${m.ratings === 1 ? "rating" : "ratings"}` : "No ratings yet"}
                </p>
                <form action={rateMovie} className="flex items-center gap-2">
                  <input type="hidden" name="movieId" value={m.id} />
                  <select name="stars" defaultValue={m.myStars ?? 0} aria-label={`Your rating for ${m.title}`} className={`${inputClass} w-36`}>
                    <option value={0}>No rating</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {"★".repeat(n)}
                      </option>
                    ))}
                  </select>
                  <button className={secondaryButton}>Save</button>
                </form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {tmdbConfigured() ? <TmdbCredit /> : null}
    </>
  );
}

const tiny = "inline-flex h-9 items-center rounded-lg border border-line-strong px-2.5 text-xs font-semibold";

type Feature = { film: Movie; startsAt: string; location: string | null; eventId: string };

/** The next confirmed movie night on the calendar, with its film. */
async function upcomingFeature(
  householdId: string,
  polls: Awaited<ReturnType<typeof householdPolls>>,
  movies: Movie[],
  now: Date,
  today: string,
): Promise<Feature | null> {
  const next = polls
    .filter((p) => p.movieIds && p.eventId && p.nightAt && new Date(p.nightAt).getTime() > now.getTime() - 4 * 3_600_000)
    .sort((a, b) => (a.nightAt! < b.nightAt! ? -1 : 1))[0];
  if (!next) return null;
  const { social } = await calendarEvents(householdId, { from: today, to: addDays(today, 90) }, { meals: false });
  const e = social.find((x) => x.id === next.eventId);
  if (!e) return null;
  const film = movies.find((m) => next.movieIds!.includes(m.id) && `Movie night: ${m.title}` === e.title);
  return film ? { film, startsAt: e.startsAt, location: e.location, eventId: e.id } : null;
}

type Night = Awaited<ReturnType<typeof householdPolls>>[number];

/** The swipeable "now showing" cards: the booked night first, then films up for a vote, then the watchlist. */
function NowShowing({ feature, nights, movies, list }: { feature: Feature | null; nights: Night[]; movies: Movie[]; list: Movie[] }) {
  const shown = new Set<string>();
  const slides: { film: Movie; badge: string; line: string }[] = [];
  if (feature) {
    shown.add(feature.film.id);
    slides.push({ film: feature.film, badge: "🗓 Scheduled Downtime", line: `${nightWhen(feature.startsAt)}${feature.location ? ` · ${feature.location}` : ""}` });
  }
  for (const p of nights)
    for (const fid of p.movieIds ?? []) {
      const m = movies.find((x) => x.id === fid);
      if (m && !shown.has(m.id) && slides.length < 5) {
        shown.add(m.id);
        slides.push({ film: m, badge: "🗳 Up for a vote", line: p.nightAt ? `For movie night, ${nightWhen(p.nightAt)}` : "Movie night vote" });
      }
    }
  for (const m of list)
    if (!shown.has(m.id) && slides.length < 5) {
      shown.add(m.id);
      slides.push({ film: m, badge: "🍿 On the watchlist", line: [m.year, m.genres.map(genreLabel).slice(0, 2).join(", ")].filter(Boolean).join(" · ") });
    }
  if (slides.length === 0) return null;
  return (
    <Carousel label="Now showing">
      {slides.map((s) => (
        <article key={s.film.id} className="card relative isolate flex min-h-52 flex-col justify-end gap-2 overflow-hidden rounded-3xl p-5">
          <FeatureBackdrop film={s.film} />
          <h2 className="font-display max-w-[85%] text-3xl leading-tight font-bold drop-shadow">{s.film.title}</h2>
          <p className="text-sm drop-shadow">{s.line}</p>
          <span className="w-fit rounded-full border border-line-strong bg-bg/70 px-3 py-1 text-xs font-semibold backdrop-blur">{s.badge}</span>
        </article>
      ))}
    </Carousel>
  );
}

/** Vote right here (D-057): a ticket per film, counts once the poll lets you see them. */
function VoteCard({ poll, me, now }: { poll: Night; me: string; now: Date }) {
  const mine = poll.votes.find((v) => v.userId === me)?.choices ?? [];
  const counts = visibleTally({ showResults: poll.showResults, open: true, options: poll.options.length, votes: poll.votes, me });
  const lead = counts ? leadingFilm(counts, poll.votes.length) : null;
  const multi = poll.type === "multi_choice";
  return (
    <section id="vote" aria-labelledby="vote-title" className="card flex scroll-mt-20 flex-col gap-3 rounded-3xl p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="vote-title" className="flex items-center gap-2 text-lg font-bold">
          <span aria-hidden="true">🗳️</span> Vote for the next movie
        </h2>
        <Pill tone="lime">⏱ {timeLeft(poll.deadline, now)}</Pill>
      </div>
      {poll.nightAt ? <p className="-mt-2 text-xs text-muted">For movie night, {nightWhen(poll.nightAt)}{multi ? " · pick any you'd watch" : ""}</p> : null}
      <form action={voteMovieNight} className="flex flex-col gap-2">
        <input type="hidden" name="pollId" value={poll.id} />
        {poll.options.map((title, i) => {
          const n = counts?.[i] ?? null;
          return (
            <label
              key={i}
              className="ticket isolate"
              data-sfx="punch:change"
            >
              <input type={multi ? "checkbox" : "radio"} name="choice" value={i} defaultChecked={mine.includes(i)} className="size-5 shrink-0 accent-[var(--accent)]" />
              <span className="ticket-name">{title}</span>
              {n !== null ? (
                <span className={`shrink-0 text-sm ${lead === i ? "font-bold" : ""}`}>
                  {n} {n === 1 ? "vote" : "votes"}
                </span>
              ) : null}
              <span className="ticket-stub" aria-hidden="true" />
            </label>
          );
        })}
        <button className={primaryButton}>{mine.length ? "Change my vote" : "Cast my vote"}</button>
      </form>
      <p className="text-xs text-muted">
        {counts
          ? lead !== null
            ? `${poll.options[lead]} is leading. Votes are counted, not ranked against anyone.`
            : "No votes yet."
          : poll.showResults === "after_close"
            ? "Counts show when voting closes."
            : "Vote to see how it's going."}{" "}
        <Link href={`/household/polls/${poll.id}`} className="underline">
          Full poll
        </Link>
      </p>
    </section>
  );
}

/** "Who's in" (D-057): your own answer, and the household's count. Names are never shown. */
async function WhosIn({ eventId, me }: { eventId: string; me: string }) {
  const r = await movieNightRsvp(eventId, me);
  const full = r.residents > 0 && r.going === r.residents;
  const choice = (value: "yes" | "no" | "clear", label: string, on: boolean) => (
    <button name="going" value={value} aria-pressed={on} className={`${on ? primaryButton : secondaryButton} flex-1`}>
      {label}
    </button>
  );
  return (
    <section id="whos-in" aria-labelledby="whos-in-title" className="card flex scroll-mt-20 flex-col gap-3 rounded-3xl p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="whos-in-title" className="flex items-center gap-2 text-lg font-bold">
          <span aria-hidden="true">🛋️</span> Who&apos;s in ({r.going}/{r.residents})
        </h2>
        {full ? <Pill tone="lime">✓ Full house!</Pill> : null}
      </div>
      <div className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: r.residents }, (_, i) => (
          <span key={i} className={`grid size-11 place-items-center rounded-full border text-lg ${i < r.going ? "border-accent bg-accent-soft" : "border-line bg-surface-sunken opacity-50"}`}>
            {i < r.going ? "🍿" : "·"}
          </span>
        ))}
      </div>
      <form action={rsvpMovieNight} className="flex gap-2">
        <input type="hidden" name="eventId" value={eventId} />
        {choice("yes", "I'm in", r.mine === true)}
        {choice("no", "Can't make it", r.mine === false)}
      </form>
      {r.mine !== null ? (
        <form action={rsvpMovieNight}>
          <input type="hidden" name="eventId" value={eventId} />
          <button name="going" value="clear" className="text-xs text-muted underline">
            Take my answer back
          </button>
        </form>
      ) : null}
      <p className="text-xs text-muted">Optional. Only you see your answer; everyone sees the count. Not answering is fine.</p>
    </section>
  );
}

/** "Which one did you mean?": TMDB's matches for what was typed, plus "add as typed". */
async function PickFilm({ pick }: { pick: { title: string; year: number | null; where: string; genres: string[] } }) {
  const matches = await searchFilms(pick.title, pick.year);
  return (
    <section id="pick" className="card halo flex flex-col gap-3 rounded-3xl p-5" aria-labelledby="pick-title">
      <h2 id="pick-title" className="text-xl font-bold tracking-tight">
        Which one did you mean?
      </h2>
      <p className="text-sm text-muted">
        {matches.length ? `Matches for “${pick.title}”. Tap the right one.` : `No matches for “${pick.title}” in the film database.`}
      </p>
      {matches.length ? (
        <ul className="grid grid-cols-3 gap-2">
          {matches.map((f) => (
            <li key={f.tmdbId}>
              <form action={addPickedMovie}>
                <input type="hidden" name="tmdbId" value={f.tmdbId} />
                <input type="hidden" name="whereToWatch" value={pick.where} />
                <button className="flex w-full flex-col gap-1 text-left" aria-label={`Add ${f.title}${f.year ? ` (${f.year})` : ""}`}>
                  <FilmPoster film={{ ...f, artwork: "poster" }} />
                  <span className="line-clamp-2 text-xs font-semibold">{f.title}</span>
                  <span className="text-[11px] text-muted">{f.year ?? "Year unknown"}</span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : null}
      <form action={addMovie}>
        <input type="hidden" name="asTyped" value="1" />
        <input type="hidden" name="title" value={pick.title} />
        <input type="hidden" name="year" value={pick.year ?? ""} />
        <input type="hidden" name="whereToWatch" value={pick.where} />
        {pick.genres.map((g) => (
          <input key={g} type="hidden" name="genre" value={g} />
        ))}
        <button className={secondaryButton}>None of these: add “{pick.title}” as typed</button>
      </form>
    </section>
  );
}

/** Pick the picture a film shows: any of TMDB's posters or scenes, or none. */
async function ArtChooser({ film }: { film: Movie }) {
  const imgs = await filmImages(film.tmdbId!);
  const option = (kind: "poster" | "backdrop", path: string) => {
    const src = tmdbImage(path, kind === "poster" ? "w185" : "w342");
    const current = film.artwork === kind && (kind === "poster" ? film.posterPath : film.backdropPath) === path;
    return src ? (
      <li key={path}>
        <form action={setMovieArtwork}>
          <input type="hidden" name="movieId" value={film.id} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="path" value={path} />
          <button
            aria-label={`Use this ${kind === "poster" ? "poster" : "scene"}`}
            aria-pressed={current}
            className={`block w-full overflow-hidden rounded-xl border-2 ${current ? "border-accent" : "border-transparent"}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- sized by TMDB */}
            <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className={`w-full object-cover ${kind === "poster" ? "aspect-[2/3]" : "aspect-video"}`} />
          </button>
        </form>
      </li>
    ) : null;
  };
  return (
    <section id="art" className="card flex flex-col gap-3 rounded-3xl p-5" aria-labelledby="art-title">
      <h2 id="art-title" className="text-xl font-bold tracking-tight">
        Picture for {film.title}
      </h2>
      <p className="text-sm text-muted">Pick a poster or a scene. It shows on the watchlist, in votes and on movie night.</p>
      {imgs.posters.length ? (
        <>
          <h3 className="text-sm font-semibold">Posters</h3>
          <ul className="grid grid-cols-4 gap-2">{imgs.posters.map((p) => option("poster", p))}</ul>
        </>
      ) : null}
      {imgs.backdrops.length ? (
        <>
          <h3 className="text-sm font-semibold">Scenes</h3>
          <ul className="grid grid-cols-2 gap-2">{imgs.backdrops.map((p) => option("backdrop", p))}</ul>
        </>
      ) : null}
      {!imgs.posters.length && !imgs.backdrops.length ? <p className="text-sm text-muted">Couldn&apos;t load other pictures just now.</p> : null}
      <div className="flex flex-wrap gap-2">
        <form action={setMovieArtwork}>
          <input type="hidden" name="movieId" value={film.id} />
          <input type="hidden" name="kind" value="none" />
          <button className={tiny}>No picture</button>
        </form>
        <Link href="/household/movies" className={tiny}>
          Done
        </Link>
      </div>
    </section>
  );
}

function Title({ m }: { m: Movie }) {
  return (
    <div className="flex flex-col">
      <span className="font-medium">
        {m.title}
        {m.year ? ` (${m.year})` : ""}
      </span>
      <span className="text-xs text-muted">
        {[m.genres.map(genreLabel).join(", "), m.whereToWatch].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}

function StatusButton({ id, status, label }: { id: string; status: string; label: string }) {
  return (
    <form action={setMovieStatus}>
      <input type="hidden" name="movieId" value={id} />
      <input type="hidden" name="status" value={status} />
      <button className={tiny}>{label}</button>
    </form>
  );
}
