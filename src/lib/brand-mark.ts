/**
 * The OOO mark (D-041): a door swung open with an arrow heading out, three small "made it" strokes,
 * on a 48×48 grid. One source for the React component and the icon generator so they never drift.
 * `cut` is the colour behind the mark: the arrow is outlined in it so it reads as passing through the frame.
 */
export function markPaths({ lime, cut, burst = true }: { lime: string; cut: string; burst?: boolean }): string {
  return [
    // Frame: top and latch side of the doorway (the hinge side is the open door itself).
    `<path d="M20 8.5 H32 a3.5 3.5 0 0 1 3.5 3.5 V41" fill="none" stroke="${lime}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
    // The open door, seen edge-on in perspective.
    `<path d="M8 11.5 L20.5 8 V43 L8 39.5 Z" fill="${lime}" stroke="${lime}" stroke-width="1.5" stroke-linejoin="round"/>`,
    `<circle cx="11.6" cy="25.6" r="1.7" fill="${cut}"/>`,
    // The arrow, outlined in the background colour so it cuts across the frame.
    `<path d="M21 22.4 H34 V17.6 L42.5 25.5 L34 33.4 V28.6 H21 Z" fill="${lime}" stroke="${cut}" stroke-width="2.2" stroke-linejoin="round" paint-order="stroke"/>`,
    burst
      ? `<path d="M38.5 7 L39.6 2.6 M41.6 9.4 L44.8 6.6 M42.4 13.4 L46.6 12.6" stroke="${lime}" stroke-width="2.2" stroke-linecap="round"/>`
      : "",
  ].join("");
}
