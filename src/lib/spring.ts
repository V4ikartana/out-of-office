/** One spring for the whole app (D-085), sampled into a CSS `linear()` easing. z: damping, w: speed. */
export function springEasing(z: number, w: number): string {
  const d = w * Math.sqrt(1 - z * z);
  const at = (t: number) => 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t));
  return `linear(${Array.from({ length: 41 }, (_, i) => (i === 40 ? 1 : Number(at(i / 40).toFixed(4)))).join(",")})`;
}
/** Soft settle, for panels. */
export const SETTLE = springEasing(0.82, 9);
/** A little overshoot, for things you touch. */
export const BOUNCE = springEasing(0.5, 11);

/** WAAPI throws on an easing it can't parse, so older browsers get a plain curve. */
export function easing(e: string): string {
  return typeof CSS !== "undefined" && CSS.supports("transition-timing-function", "linear(0,1)") ? e : "cubic-bezier(.2,.9,.3,1)";
}

/** True when the phone or the app setting asks for less motion. */
export function calm(): boolean {
  return document.documentElement.getAttribute("data-motion") === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
}
