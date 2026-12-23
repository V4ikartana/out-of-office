import { isTmdbPath } from "@/domain/movies/tmdb";

/**
 * Poster proxy (D-055): residents' phones fetch film pictures from us, not from TMDB directly, because
 * some Indian networks block TMDB. Signed-in only (proxy.ts), fixed sizes, TMDB paths only, so this can't
 * be used to fetch anything else. Pictures never change at a given path, so browsers keep them for a year.
 */
const SIZES = new Set(["w185", "w342", "w500", "w780", "w1280"]);

export async function GET(_req: Request, ctx: { params: Promise<{ size: string; file: string }> }) {
  const { size, file } = await ctx.params;
  const path = `/${file}`;
  if (!SIZES.has(size) || !isTmdbPath(path)) return new Response("Not found", { status: 404 });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`https://image.tmdb.org/t/p/${size}${path}`, { signal: AbortSignal.timeout(8000) });
      if (res.status === 404) return new Response("Not found", { status: 404 });
      if (!res.ok) continue;
      const type = res.headers.get("content-type") ?? "";
      if (!/^image\/(jpeg|png)$/.test(type)) return new Response("Not found", { status: 404 });
      return new Response(res.body, {
        headers: {
          "Content-Type": type,
          "Cache-Control": "private, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      // dropped connection: try once more
    }
  }
  return new Response("Picture unavailable", { status: 502 });
}
