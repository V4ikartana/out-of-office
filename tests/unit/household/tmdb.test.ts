import { describe, expect, it } from "vitest";
import { filmPicture, genresFromTmdb, isTmdbPath, leadingFilm, tmdbImage, toFilmMatch } from "@/domain/movies/tmdb";

describe("TMDB artwork (D-055)", () => {
  it("accepts only TMDB image paths", () => {
    expect(isTmdbPath("/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg")).toBe(true);
    for (const bad of ["https://x.test/a.jpg", "/../a.jpg", "/a.svg", "a.jpg", "/a b.jpg", "", null, 4])
      expect(isTmdbPath(bad)).toBe(false);
    expect(tmdbImage("/a.jpg", "w342")).toBe("/api/poster/w342/a.jpg");
    expect(tmdbImage("//evil.test/a.jpg", "w342")).toBeNull();
  });

  it("maps genres, drops unknown ids and caps at five", () => {
    expect(genresFromTmdb([878, 12, 28, 99999])).toEqual(["scifi", "action"]);
    expect(genresFromTmdb([28, 35, 18, 53, 27, 10749, 878])).toHaveLength(5);
  });

  it("cleans search results and refuses adult, linky or broken records", () => {
    expect(
      toFilmMatch({ id: 1, title: "  Demo   Film ", release_date: "2024-02-27", poster_path: "/p.jpg", backdrop_path: "http://x", genre_ids: [35] }),
    ).toEqual({ tmdbId: 1, title: "Demo Film", year: 2024, posterPath: "/p.jpg", backdropPath: null, genres: ["comedy"] });
    expect(toFilmMatch({ id: 2, title: "Demo", adult: true })).toBeNull();
    expect(toFilmMatch({ id: 3, title: "watch at www.example.test" })).toBeNull();
    expect(toFilmMatch({ id: -1, title: "Demo" })).toBeNull();
    expect(toFilmMatch({ id: 4, title: "Demo", release_date: "" })?.year).toBeNull();
  });

  it("shows the picture the household chose, falling back sensibly", () => {
    const both = { posterPath: "/p.jpg", backdropPath: "/b.jpg" };
    expect(filmPicture({ ...both, artwork: "poster" }, "card")).toEqual({ kind: "poster", path: "/p.jpg" });
    expect(filmPicture({ ...both, artwork: "backdrop" }, "hero")).toEqual({ kind: "backdrop", path: "/b.jpg" });
    expect(filmPicture({ ...both, artwork: "none" }, "hero")).toBeNull();
    expect(filmPicture({ posterPath: null, backdropPath: "/b.jpg", artwork: "poster" }, "card")).toEqual({ kind: "backdrop", path: "/b.jpg" });
    expect(filmPicture({ posterPath: null, backdropPath: null, artwork: "poster" }, "hero")).toBeNull();
  });

  it("names a leader only from visible votes and never on a tie", () => {
    expect(leadingFilm([2, 1, 0], 3)).toBe(0);
    expect(leadingFilm([1, 1], 2)).toBeNull();
    expect(leadingFilm([0, 0], 0)).toBeNull();
  });
});
