import type { Page } from "@playwright/test";

/** Counts every Web Audio source the page starts, so sound can be tested without a speaker. Call before `goto`. */
export async function countSounds(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const w = window as unknown as { __sounds: number };
    w.__sounds = 0;
    // Buffer sources (noise) have their own `start`, separate from the one oscillators use.
    for (const proto of [OscillatorNode.prototype, AudioBufferSourceNode.prototype] as { start: (...a: number[]) => void }[]) {
      const start = proto.start;
      proto.start = function (...a) {
        w.__sounds++;
        return start.apply(this, a);
      };
    }
  });
  return () => page.evaluate(() => (window as unknown as { __sounds: number }).__sounds);
}
