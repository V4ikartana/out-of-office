-- OOO migration 0034: film artwork from TMDB (D-055). Each film may carry a TMDB id and image paths;
-- the household picks which picture shows (poster, a scene, or none). Paths are TMDB CDN paths only
-- (a slash, letters/digits/_-, an image extension), never URLs, so nothing else can be pointed at.
create type public.movie_artwork as enum ('poster', 'backdrop', 'none');

alter table public.movies
  add column tmdb_id int check (tmdb_id > 0),
  add column poster_path text check (poster_path ~ '^/[A-Za-z0-9_-]{1,64}\.(jpg|png)$'),
  add column backdrop_path text check (backdrop_path ~ '^/[A-Za-z0-9_-]{1,64}\.(jpg|png)$'),
  add column artwork public.movie_artwork not null default 'poster';

-- Any resident may set or change a film's picture (equal say); null paths clear it.
create function public.set_movie_artwork(p_id uuid, p_tmdb_id int, p_poster text, p_backdrop text, p_artwork public.movie_artwork)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.movies;
begin
  select * into m from public.movies where id = p_id for update;
  if not found then raise exception 'film not found' using errcode = 'P0002'; end if;
  perform public.assert_member(m.household_id);
  update public.movies
     set tmdb_id = p_tmdb_id, poster_path = p_poster, backdrop_path = p_backdrop, artwork = p_artwork, updated_at = now()
   where id = m.id;
end;
$$;

revoke execute on function public.set_movie_artwork(uuid, int, text, text, public.movie_artwork) from public, anon, authenticated, service_role;
grant execute on function public.set_movie_artwork(uuid, int, text, text, public.movie_artwork) to authenticated;
