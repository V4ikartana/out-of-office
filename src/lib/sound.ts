/**
 * Small sound effects (D-085), made on the phone with Web Audio: no files, no downloads. They only follow
 * something the resident just did, carry no information of their own, and are silent when switched off in
 * Display and accessibility, and on the emergency screen.
 */
export const SOUNDS = ["print", "tear", "punch", "stamp", "lid", "switch"] as const;
export type Sound = (typeof SOUNDS)[number];

export function isSound(s: string | undefined): s is Sound {
  return (SOUNDS as readonly string[]).includes(s ?? "");
}

let ctx: AudioContext | null = null;
let out: GainNode | null = null;

function allowed(): boolean {
  return document.documentElement.getAttribute("data-sound") !== "off" && !location.pathname.startsWith("/household/emergency");
}

/** Browsers only start audio inside a tap, so the shell calls this on every tap; it's cheap once running. */
export function unlockSound(): void {
  if (!allowed()) return;
  try {
    if (!ctx) {
      // "ambient" mixes with the resident's music and asks the phone to respect its silent switch.
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "ambient";
      ctx = new AudioContext();
      out = ctx.createGain();
      out.gain.value = 0.3;
      out.connect(ctx.destination);
    }
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
  } catch {
    ctx = null; // no audio here: the app is the same without it
  }
}

/** Filtered noise: paper, clicks and rollers. `shape` gives the loudness at 0–1 through the sound. */
function noise(at: number, dur: number, type: BiquadFilterType, from: number, to: number, shape: (t: number) => number, q = 0.8) {
  const c = ctx!;
  const n = Math.ceil(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * shape(i / n);
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + dur);
  src.connect(f).connect(out!);
  src.start(at);
}

function tone(at: number, dur: number, from: number, to: number, gain: number, type: OscillatorType = "sine") {
  const c = ctx!;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out!);
  o.start(at);
  o.stop(at + dur);
}

const fade = (t: number) => (1 - t) ** 3;

const PLAY: Record<Sound, (t: number) => void> = {
  // Nine lines through a small printer, in step with the paper.
  print(t) {
    for (let i = 0; i < 9; i++) {
      const at = t + i * 0.128;
      noise(at, 0.058, "bandpass", 2600, 1900, (x) => 1.7 * (1 - x), 2.5);
      tone(at, 0.05, 150, 120, 0.09, "square");
    }
  },
  // Fibres letting go: noise that opens up, broken into crackles.
  tear(t) {
    let grain = 1;
    let n = 0;
    noise(t, 0.36, "bandpass", 1100, 5200, (x) => {
      if (n++ % 90 === 0) grain = Math.random() < 0.3 ? 0.15 : 0.5 + Math.random() * 0.5;
      return 1.6 * grain * Math.sin(Math.PI * Math.min(1, x * 1.15)) ** 0.6;
    });
  },
  punch(t) {
    noise(t, 0.03, "highpass", 2200, 1800, fade);
    tone(t, 0.09, 210, 70, 0.7);
    noise(t + 0.075, 0.025, "highpass", 3200, 2600, (x) => 0.4 * fade(x));
  },
  stamp(t) {
    tone(t, 0.2, 130, 42, 1);
    noise(t, 0.09, "lowpass", 900, 240, fade);
  },
  lid(t) {
    for (const [f, g] of [[1860, 0.38], [2790, 0.2], [4120, 0.1]] as const) tone(t, 0.55, f, f * 0.995, g);
  },
  switch(t) {
    noise(t, 0.014, "highpass", 2600, 2200, fade);
    noise(t + 0.03, 0.02, "bandpass", 1500, 1100, fade, 1.5);
  },
};

/** Plays now, or `delay` seconds from now. Does nothing when sound is off or the browser hasn't allowed audio yet. */
export function play(sound: Sound, delay = 0): void {
  if (!ctx || !out || ctx.state !== "running" || !allowed()) return;
  PLAY[sound](ctx.currentTime + 0.005 + delay);
}
