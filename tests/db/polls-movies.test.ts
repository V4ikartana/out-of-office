/**
 * Polls and movies (BR-DEC-01, BR-FUN-01, migration 0018). Demo fixtures only (D-015).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { as, createDb, expectError, seedHousehold, type Db, type Household } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});

const later = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

const poll = (by: string, H: Household, o: { question?: string; type?: string; options?: string[]; showResults?: string; movies?: string[]; nightAt?: string }) =>
  as(db, by, async (tx) =>
    (await tx.query<{ id: string }>(
      `select public.create_poll($1, $2, $3::public.poll_type, $4::text[], $5, $6::public.poll_show_results, $7::uuid[], $8) id`,
      [H.id, o.question ?? "Get a water purifier?", o.type ?? "yes_no_abstain", o.options ?? [], later(48), o.showResults ?? "after_vote", o.movies ?? null, o.nightAt ?? null],
    )).rows[0].id);
const vote = (by: string, id: string, choices: number[]) => as(db, by, (tx) => tx.query(`select public.vote_poll($1, $2::int[], null)`, [id, choices]));
const votesSeen = (by: string, id: string) =>
  as(db, by, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int n from public.poll_votes where poll_id = $1`, [id])).rows[0].n);
const movie = (by: string, H: Household, title: string, where: string | null = null) =>
  as(db, by, async (tx) => (await tx.query<{ id: string }>(`select public.add_movie($1, $2, null, '{comedy}', $3) id`, [H.id, title, where])).rows[0].id);
/** Push a poll past its deadline, as time passing would. */
const expire = (id: string) => db.query(`update public.polls set deadline = now() - interval '1 minute' where id = $1`, [id]);

describe("polls (FSD §6.10)", () => {
  it("keeps others' votes hidden until you vote, or until close, as the poll says", async () => {
    const H = await seedHousehold(db, "PollSee");
    const [a, b, c] = H.members;
    const afterVote = await poll(a, H, {});
    await vote(a, afterVote, [0]);
    expect(await votesSeen(b, afterVote)).toBe(0); // B hasn't voted
    await vote(b, afterVote, [1]);
    expect(await votesSeen(b, afterVote)).toBe(2);

    const afterClose = await poll(a, H, { showResults: "after_close", type: "multi_choice", options: ["Tea", "Coffee", "Juice"] });
    await vote(a, afterClose, [0, 2]);
    await vote(b, afterClose, [1]);
    expect(await votesSeen(b, afterClose)).toBe(1); // only their own
    await expectError(as(db, b, (tx) => tx.query(`select public.end_poll($1, 'closed')`, [afterClose])), /whoever asked/);
    await as(db, a, (tx) => tx.query(`select public.end_poll($1, 'closed')`, [afterClose]));
    expect(await votesSeen(c, afterClose)).toBe(2);
    await expectError(vote(c, afterClose, [0]), /closed/);
  });

  it("lets you change your vote until close, and checks choices for the poll type", async () => {
    const H = await seedHousehold(db, "PollVote");
    const [a] = H.members;
    const id = await poll(a, H, { type: "single_choice", options: ["Grey", "Blue"] });
    await expectError(vote(a, id, [0, 1]), /choose from the options/);
    await expectError(vote(a, id, [2]), /choose from the options/);
    await vote(a, id, [0]);
    await vote(a, id, [1]);
    const mine = await as(db, a, (tx) => tx.query(`select choices from public.poll_votes where poll_id = $1`, [id]));
    expect(mine.rows).toEqual([{ choices: [1] }]);
    await expire(id);
    await expectError(vote(a, id, [0]), /closed/);
    await expectError(poll(a, H, { type: "single_choice", options: ["Same", "same"] }), /different/);
  });

  it("changes no governed setting and notifies the others, never the asker (AC1)", async () => {
    const H = await seedHousehold(db, "PollAc1");
    const [a, b, c] = H.members;
    const before = await db.query<{ n: number }>(`select count(*)::int n from public.proposals where household_id = $1`, [H.id]);
    const id = await poll(a, H, { question: "Raise the rent?" });
    for (const m of [a, b, c]) await vote(m, id, [0]);
    await as(db, a, (tx) => tx.query(`select public.end_poll($1, 'closed')`, [id]));
    const after = await db.query<{ n: number }>(`select count(*)::int n from public.proposals where household_id = $1`, [H.id]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
    const told = await db.query<{ user_id: string; type: string }>(
      `select user_id, event_type type from public.notifications where household_id = $1 and event_type like 'poll.%' order by event_type, user_id`, [H.id]);
    expect(told.rows.every((r) => r.user_id !== a)).toBe(true);
    expect(told.rows.map((r) => r.type).sort()).toEqual(["poll.closed", "poll.closed", "poll.created", "poll.created"]);
  });

  it("is shared with the household only and can't be written directly", async () => {
    const H = await seedHousehold(db, "PollIso");
    const other = await seedHousehold(db, "PollIsoOther");
    const id = await poll(H.members[0], H, {});
    const seen = await as(db, other.members[0], (tx) => tx.query(`select count(*)::int n from public.polls where id = $1`, [id]));
    expect(seen.rows[0]).toEqual({ n: 0 });
    await expectError(vote(other.members[0], id, [0]), /member/);
    await expectError(as(db, H.members[1], (tx) => tx.query(`update public.polls set status = 'cancelled' where id = $1`, [id])), /permission/);
    await expectError(as(db, H.members[1], (tx) => tx.query(`insert into public.poll_votes values ($1, $2, $3, '{0}')`, [id, H.id, H.members[1]])), /permission/);
  });
});

describe("movies (FSD §6.11)", () => {
  it("takes user-entered titles and refuses links (AC1, AC2)", async () => {
    const H = await seedHousehold(db, "MovieLinks");
    const [a] = H.members;
    await movie(a, H, "Demo Film", "Some subscription service");
    await expectError(movie(a, H, "Demo Film 2", "https://example.test/watch"), /check/);
    await expectError(movie(a, H, "www.example.test", null), /check/);
  });

  it("keeps ratings private and shows the household an average and count", async () => {
    const H = await seedHousehold(db, "MovieRate");
    const [a, b] = H.members;
    const id = await movie(a, H, "Demo Film");
    await expectError(as(db, a, (tx) => tx.query(`select public.rate_movie($1, 5)`, [id])), /watched/);
    await as(db, a, (tx) => tx.query(`select public.set_movie_status($1, 'watched')`, [id]));
    await as(db, a, (tx) => tx.query(`select public.rate_movie($1, 5)`, [id]));
    await as(db, b, (tx) => tx.query(`select public.rate_movie($1, 2)`, [id]));
    const bSees = await as(db, b, (tx) => tx.query(`select stars from public.movie_ratings where movie_id = $1`, [id]));
    expect(bSees.rows).toEqual([{ stars: 2 }]);
    const summary = await as(db, b, (tx) => tx.query(`select average::text avg, ratings from public.movie_rating_summary($1)`, [H.id]));
    expect(summary.rows).toEqual([{ avg: "3.5", ratings: 2 }]);
  });

  it("puts a movie night on the calendar only after the poll closes and a resident confirms (AC3)", async () => {
    const H = await seedHousehold(db, "MovieNight");
    const [a, b] = H.members;
    const films = [await movie(a, H, "Demo Film A"), await movie(a, H, "Demo Film B")];
    const id = await poll(a, H, { question: "Saturday's film?", type: "single_choice", movies: films, nightAt: later(96) });
    const opts = await as(db, a, (tx) => tx.query(`select options from public.polls where id = $1`, [id]));
    expect(opts.rows[0]).toEqual({ options: ["Demo Film A", "Demo Film B"] });
    await vote(a, id, [1]);
    const confirm = (by: string) =>
      as(db, by, async (tx) => (await tx.query<{ e: string }>(`select public.confirm_movie_night($1, 1, $2, 'Popcorn') e`, [id, later(96)])).rows[0].e);
    await expectError(confirm(b), /wait for the poll/);
    await expire(id);
    const eventId = await confirm(b);
    const ev = await as(db, a, (tx) => tx.query(`select title, description from public.calendar_events where id = $1`, [eventId]));
    expect(ev.rows[0]).toEqual({ title: "Movie night: Demo Film B", description: "Snacks: Popcorn" });
    await expectError(confirm(a), /already on the calendar/);
    await expectError(poll(a, H, { type: "single_choice", movies: [films[0], films[0]], nightAt: later(96) }), /once/);
  });
});

describe("film artwork (D-055, migration 0034)", () => {
  const art = (by: string, id: string, poster: string | null, backdrop: string | null, kind = "poster") =>
    as(db, by, (tx) => tx.query(`select public.set_movie_artwork($1, 4242, $2, $3, $4::public.movie_artwork)`, [id, poster, backdrop, kind]));

  it("lets any resident set a film's TMDB picture and choose which one shows", async () => {
    const H = await seedHousehold(db, "MovieArt");
    const [a, b] = H.members;
    const id = await movie(a, H, "Demo Film Art");
    await art(b, id, "/demoPoster_1.jpg", "/demoScene-2.jpg", "backdrop");
    const row = await as(db, a, async (tx) =>
      (await tx.query(`select tmdb_id, poster_path, backdrop_path, artwork from public.movies where id = $1`, [id])).rows[0]);
    expect(row).toEqual({ tmdb_id: 4242, poster_path: "/demoPoster_1.jpg", backdrop_path: "/demoScene-2.jpg", artwork: "backdrop" });
  });

  it("only takes TMDB image paths, never URLs, and only in your own household", async () => {
    const H = await seedHousehold(db, "MovieArtBad");
    const other = await seedHousehold(db, "MovieArtOther");
    const id = await movie(H.members[0], H, "Demo Film Paths");
    await expectError(art(H.members[0], id, "https://example.test/x.jpg", null), /check/);
    await expectError(art(H.members[0], id, "/../../x.jpg", null), /check/);
    await expectError(art(H.members[0], id, "/x.svg", null), /check/);
    await expectError(art(other.members[0], id, "/ok.jpg", null), /not a member|permission|42501/i);
    await expectError(as(db, H.members[0], (tx) => tx.query(`update public.movies set poster_path = '/x.jpg' where id = $1`, [id])), /permission denied/);
  });
});

describe("who's in for movie night (D-057, migration 0035)", () => {
  const night = async (H: Household) => {
    const [a] = H.members;
    const films = [await movie(a, H, "Demo RSVP A"), await movie(a, H, "Demo RSVP B")];
    const id = await poll(a, H, { question: "Friday's film?", type: "single_choice", movies: films, nightAt: later(96) });
    await vote(a, id, [0]);
    await expire(id);
    return as(db, a, async (tx) => (await tx.query<{ e: string }>(`select public.confirm_movie_night($1, 0, $2, null) e`, [id, later(96)])).rows[0].e);
  };
  const rsvp = (by: string, e: string, going: boolean | null) =>
    as(db, by, (tx) => tx.query(`select public.set_movie_night_rsvp($1, $2)`, [e, going]));
  const counts = (by: string, e: string) => as(db, by, async (tx) => (await tx.query(`select * from public.movie_night_counts($1)`, [e])).rows[0]);

  it("shows the household counts only, and each answer only to its owner", async () => {
    const H = await seedHousehold(db, "RsvpCounts");
    const [a, b, c] = H.members;
    const e = await night(H);
    await rsvp(a, e, true);
    await rsvp(b, e, false);
    expect(await counts(c, e)).toEqual({ going: 1, not_going: 1, residents: 3 });
    await rsvp(b, e, true);
    await rsvp(a, e, null); // took the answer back
    expect(await counts(c, e)).toEqual({ going: 1, not_going: 0, residents: 3 });
    const cSees = await as(db, c, (tx) => tx.query(`select count(*)::int n from public.movie_night_rsvps where event_id = $1`, [e]));
    expect((cSees.rows[0] as { n: number }).n).toBe(0);
    const bSees = await as(db, b, (tx) => tx.query(`select going from public.movie_night_rsvps where event_id = $1`, [e]));
    expect(bSees.rows).toEqual([{ going: true }]);
  });

  it("refuses other households, ordinary events and direct writes", async () => {
    const H = await seedHousehold(db, "RsvpGuard");
    const other = await seedHousehold(db, "RsvpOther");
    const e = await night(H);
    await expectError(rsvp(other.members[0], e, true), /not a member|42501/i);
    await expectError(counts(other.members[0], e), /not a member|42501/i);
    const plain = await as(db, H.members[0], async (tx) =>
      (await tx.query<{ id: string }>(`insert into public.calendar_events (household_id, title, starts_at, created_by, updated_by) values ($1, 'Demo dinner', $2, auth.uid(), auth.uid()) returning id`, [H.id, later(24)])).rows[0].id,
    ).catch(async () => (await db.query<{ id: string }>(`insert into public.calendar_events (household_id, title, starts_at, created_by, updated_by) values ($1, 'Demo dinner', $2, $3, $3) returning id`, [H.id, later(24), H.members[0]])).rows[0].id);
    await expectError(rsvp(H.members[0], plain, true), /not a movie night/);
    await expectError(as(db, H.members[0], (tx) => tx.query(`insert into public.movie_night_rsvps (household_id, event_id, user_id, going) values ($1, $2, auth.uid(), true)`, [H.id, e])), /permission denied/);
  });
});
