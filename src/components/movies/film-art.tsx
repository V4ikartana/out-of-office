/* eslint-disable @next/next/no-img-element -- TMDB serves sized images itself; no optimiser quota used. */
import { filmPicture, tmdbImage, type Artwork } from "@/domain/movies/tmdb";

/** What a film needs to be pictured. */
export interface Pictured {
  title: string;
  year?: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  artwork: Artwork;
}

/**
 * A film's poster (D-055): the household's chosen TMDB picture, or an original typographic "poster"
 * in the brand colours when there's none. Images are decorative; the title is always written nearby.
 */
export function FilmPoster({ film, className = "", glow = false }: { film: Pictured; className?: string; glow?: boolean }) {
  const pic = filmPicture(film, "card");
  const src = pic ? tmdbImage(pic.path, pic.kind === "poster" ? "w342" : "w780") : null;
  return (
    <div
      className={`relative aspect-[2/3] overflow-hidden rounded-2xl border ${glow ? "glow-accent border-accent" : "border-line"} bg-surface-sunken ${className}`}
    >
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" />
      ) : (
        <div className="flex size-full flex-col justify-between bg-[radial-gradient(circle_at_30%_20%,color-mix(in_srgb,var(--accent)_22%,transparent),transparent_60%),linear-gradient(160deg,var(--surface-raised),var(--surface-sunken))] p-3">
          <span aria-hidden="true" className="text-xs font-bold tracking-[0.2em] text-accent-text">OOO PICTURES</span>
          <span className="font-display text-lg leading-tight font-bold break-words">{film.title}</span>
          <span aria-hidden="true" className="text-[10px] tracking-widest text-muted uppercase">
            {film.year ? `${film.year} · ` : ""}Now showing in the living room
          </span>
        </div>
      )}
    </div>
  );
}

/** Wide picture for "tonight's feature": the chosen scene, else the poster, faded into the page. */
export function FeatureBackdrop({ film }: { film: Pictured }) {
  const pic = filmPicture(film, "hero");
  const src = pic ? tmdbImage(pic.path, pic.kind === "backdrop" ? "w1280" : "w500") : null;
  if (!src) return null;
  // Sits behind the card's content; the card must be `isolate` (or `halo`, which is).
  return (
    <span aria-hidden="true" className="absolute inset-0 -z-10">
      <img
        src={src}
        alt=""
        decoding="async"
        referrerPolicy="no-referrer"
        className={`absolute inset-0 size-full object-cover ${pic?.kind === "poster" ? "object-top blur-[2px] scale-110" : ""}`}
      />
      <span className="absolute inset-0 bg-[linear-gradient(180deg,rgb(14_17_20/.15),rgb(14_17_20/.75)_60%,var(--bg))]" />
    </span>
  );
}

/** TMDB's required credit (their API terms). */
export function TmdbCredit() {
  return (
    <p className="text-center text-xs text-muted">
      Posters and film details from{" "}
      <a href="https://www.themoviedb.org" rel="noreferrer noopener" target="_blank" className="underline">
        TMDB
      </a>
      . This product uses the TMDB API but is not endorsed or certified by TMDB.
    </p>
  );
}
