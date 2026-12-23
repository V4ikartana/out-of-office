/** Shared pieces for the festive looks (D-087). Decorative SVG in the flat's own 390 × 780 coordinates. */
import type { ReactNode } from "react";

/** What a look may use: whether it's dark outside, the year, and a birthday person's first name. */
export interface LookProps {
  night: boolean;
  year: number;
  name: string;
}
export interface LookArt {
  /** Behind the building: hills, domes, an effigy. */
  back?: (p: LookProps) => ReactNode;
  /** Over the rooms. Must stay clear of the greeting, the room names and the emergency button. */
  front: (p: LookProps) => ReactNode;
  /** Draws its own night sky, so the usual moon steps aside; "always" hides the sun too. */
  ownMoon?: true | "always";
}
interface At {
  x: number;
  y: number;
  s?: number;
}

export const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Scattered but fixed, so the server and the phone draw the same thing. */
export const scatter = (i: number, n: number) => {
  const v = Math.sin(i * n + 1.7) * 43758.5;
  return v - Math.floor(v);
};
/** Rounded, so the server's and the phone's drawings are the same text. */
const r1 = (n: number) => Math.round(n * 10) / 10;

export const STAR = "M0-5l1.6 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.3 1.8.8-3.6-2.7-2.4 3.6-.4z";
export const TRICOLOUR = ["#ff9933", "#f7f5ee", "#138808"];

export const Diya = ({ x, y, s = 1 }: At) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <circle cy="-11" r="15" fill="#ffb52e" opacity=".22" />
    <g className="fx-flicker"><path d="M0-20q7 9 0 14q-7-5 0-14" fill="#ffd67a" /><path d="M0-14q3 5 0 8q-3-3 0-8" fill="#fff" /></g>
    <path d="M-11-6h22q-2 9-11 9t-11-9z" fill="#b4512a" /><path d="M-11-6h22v2.5h-22z" fill="#e58a4a" />
  </g>
);
export const Diyas = ({ xs, y, s }: { xs: number[]; y: number; s: number }) => xs.map((x) => <Diya key={x} x={x} y={y} s={s} />);

export const Burst = ({ x, y, r, c }: At & { r: number; c: string }) => (
  <g transform={`translate(${x} ${y})`} stroke={c} strokeWidth="2.2" strokeLinecap="round">
    <g className="fx-twinkle">
      {range(12).map((i) => (
        <g key={i} transform={`rotate(${i * 30})`}>
          <path d={`M0 ${r1(-r * 0.35)}V${r1(-r * (i % 2 ? 0.8 : 1))}`} /><circle cy={r1(-r * (i % 2 ? 0.95 : 1.15))} r="1.4" fill={c} stroke="none" />
        </g>
      ))}
    </g>
  </g>
);

export const Garland = ({ from, to, y, n, dip }: { from: number; to: number; y: number; n: number; dip: number }) =>
  range(n).flatMap((k) => {
    const w = (to - from) / n;
    return range(9).map((i) => {
      const t = i / 9;
      return <circle key={`${k}-${i}`} cx={r1(from + k * w + t * w)} cy={r1(y + dip * 4 * t * (1 - t))} r="3.6" fill={i % 2 ? "#ff9d1e" : "#ffcf33"} />;
    });
  });
/** Marigolds and mango leaves along the roof line. */
export const Toran = () => (
  <>
    <Garland from={6} to={384} y={217} n={6} dip={13} />
    {range(7).map((i) => <path key={i} d={`M${6 + i * 63} 216l-5 12 5 7 5-7z`} fill="#4f9a3a" />)}
  </>
);
/** Pennants along the roof line. */
export const Pennants = ({ colours }: { colours: string[] }) =>
  range(21).map((i) => <path key={i} d={`M${r1(5 + i * 18.2)} 212h15l-7.5 17z`} fill={colours[i % colours.length]} />);

export const Kandil = ({ x, y }: At) => (
  <g transform={`translate(${x} ${y})`}><path d="M0-26v12" stroke="#efe6d1" strokeWidth="1.5" /><circle r="30" fill="#ff7a3c" opacity=".2" /><path d="M0-15L15 0 0 15-15 0z" fill="#ff5a3c" /><path d="M0-15L7 0 0 15-7 0z" fill="#ffc53d" /><g className="fx-sway"><path d="M-9 9l-3 20M-3 14l-1 20M3 14l1 20M9 9l3 20" stroke="#ff9ab0" strokeWidth="2.5" /></g></g>
);
export const Fanous = ({ x, y, c, l = 20, s = 1 }: At & { c: string; l?: number }) => (
  <g transform={`translate(${x} ${y})`}><path d={`M0-${l}V0`} stroke="#efe6d1" /><g transform={`scale(${s})`}><circle cy="17" r="24" fill={c} opacity=".2" /><path d="M-7 5Q0-7 7 5z" fill="#e0b04a" /><path d="M-9 5h18l3 12-3 13h-18l-3-13z" fill={c} /><path className="fx-flicker" d="M-3 5h6l1 12-1 13h-6l-1-13z" fill="#ffe9a8" /><path d="M-9 30h18l-3 5h-12z" fill="#e0b04a" /></g></g>
);
export const Kite = ({ x, y, c, d, s = 1, a = 0, to }: At & { c: string; d: string; a?: number; to?: [number, number] }) => (
  <>
    {to ? <path d={`M${x} ${y}Q${r1((x + to[0]) / 2 + 14)} ${r1((y + to[1]) / 2 + 20)} ${to[0]} ${to[1]}`} stroke="#fff" strokeWidth="1" opacity=".75" fill="none" /> : null}
    <g transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`}><g className={to ? "fx-sway" : undefined}><path d="M0-22L19 0 0 22-19 0z" fill={c} /><path d="M0-22L19 0 0 0zM0 22L-19 0 0 0z" fill={d} /><path d="M0-22V22M-19 0Q0-13 19 0" stroke="#0004" strokeWidth="1.2" fill="none" /><path d="M0 22l-7 11h14z" fill={c} /></g></g>
  </>
);
export const Splat = ({ x, y, r, c }: At & { r: number; c: string }) => (
  <g transform={`translate(${x} ${y})`} fill={c} opacity=".85"><circle r={r} />{range(11).map((i) => { const a = (i * 33 * Math.PI) / 180; const d = r * (1.05 + (i % 3) * 0.28); return <circle key={i} cx={r1(Math.cos(a) * d)} cy={r1(Math.sin(a) * d)} r={r1(r * (0.34 - (i % 3) * 0.1))} />; })}</g>
);
export const Powder = ({ x, y, c }: At & { c: string }) => (
  <g fill={c} transform={`translate(${x} ${y})`}>
    {range(9).map((i) => <circle key={i} cx={r1(Math.cos(i * 2.4) * (6 + i * 2.6))} cy={r1(Math.sin(i * 2.4) * (4 + i * 1.5))} r={r1(15 - i * 0.9)} opacity=".34" />)}
    {range(14).map((i) => <circle key={`d${i}`} cx={r1(Math.cos(i * 1.9) * (26 + i * 1.3))} cy={r1(Math.sin(i * 1.9) * (16 + i))} r={r1(1 + (i % 3) * 0.6)} />)}
  </g>
);
export const Balloon = ({ x, y, c, l = 40, s = 1 }: At & { c: string; l?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><g className="fx-sway"><path d={`M0 17q6 ${l / 2} 0 ${l}`} stroke="#fff" opacity=".6" fill="none" /><ellipse rx="13" ry="16" fill={c} /><path d="M-3 18h6l-3-4z" fill={c} /><ellipse cx="-4" cy="-6" rx="3" ry="5" fill="#fff" opacity=".45" /></g></g>
);
export const Gift = ({ x, y, c, d, w = 24, h = 20 }: At & { c: string; d: string; w?: number; h?: number }) => (
  <g transform={`translate(${x} ${y})`}><path d={`M${-w / 2} 0v-${h}h${w}v${h}z`} fill={c} /><path d={`M-2.5 0v-${h}h5v${h}z`} fill={d} /><path d={`M0-${h}q-12-10-9 0zM0-${h}q12-10 9 0z`} fill={d} /></g>
);
export const Candle = ({ x, y, h = 20, s = 1 }: At & { h?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><circle cy={-h - 8} r="17" fill="#ffd9a0" opacity=".16" /><path d={`M-5 0v-${h}h10v${h}z`} fill="#f6f2e6" /><path d={`M0-${h + 13}q5 7 0 11-5-4 0-11`} fill="#ffd67a" /></g>
);
const LILIES: [number, number, number][] = [[-9, -34, -20], [8, -40, 16], [0, -26, 0]];
export const Lily = ({ x, y, s = 1 }: At) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><path d="M0 0Q-3-20-9-32M0 0Q2-22 8-38M0 0V-24" stroke="#5d7f4c" strokeWidth="2.2" fill="none" />{LILIES.map(([a, b, r]) => <g key={a} transform={`translate(${a} ${b}) rotate(${r})`}><path d="M0 6q-10-6-9-16 6 1 9 7 3-6 9-7 1 10-9 16z" fill="#fbfaf5" /><path d="M0 3V-3" stroke="#e8c25a" strokeWidth="2" /></g>)}<path d="M-8 0h16l-3 17h-10z" fill="#9fb4bd" /></g>
);
export const Egg = ({ x, y, c, d, s = 1 }: At & { c: string; d: string }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}><path d="M0-24q11 9 11 17t-11 9-11-9 11-17z" fill={c} /><path d="M-10-9l5 4 5-4 5 4 5-4" stroke={d} strokeWidth="2.6" fill="none" /><circle cx="-3" cy="-15" r="1.6" fill={d} /><circle cx="4" cy="-14" r="1.6" fill={d} /></g>
);
export const Dhol = () => (
  <g transform="translate(44 195) scale(.62)"><path d="M-22-16h44v32h-44z" fill="#b3302a" /><ellipse cx="-22" rx="7" ry="17" fill="#f3e3c0" stroke="#7a4419" strokeWidth="2.5" /><ellipse cx="22" rx="7" ry="17" fill="#f3e3c0" stroke="#7a4419" strokeWidth="2.5" /><path d="M-20-15l10 30 10-30 10 30 10-30" stroke="#ffc53d" strokeWidth="2" fill="none" /><path d="M34-14l16 12M34 14l16-9" stroke="#c98b4c" strokeWidth="3.5" strokeLinecap="round" /></g>
);
/** Something on the kitchen counter, between the fruit and the pot. */
export const Plate = ({ w = 24, children }: { w?: number; children: ReactNode }) => (
  <g transform="translate(98 576)"><path d={`M-${w}-4h${2 * w}l-6 5h-${2 * w - 12}z`} fill="#efe6d1" />{children}</g>
);
/** A flower pattern on the floor by the front door. */
export const Rangoli = ({ x = 300, y = 632, r = 30, n = 10, colours }: { x?: number; y?: number; r?: number; n?: number; colours: string[] }) => (
  <g transform={`translate(${x} ${y}) scale(1 .3)`}>{colours.map((c, k) => <g key={c}>{range(n).map((i) => <ellipse key={i} cy={-r + (k * r) / 4.6} rx={r1(8 - k * 1.3)} ry={9 - k} fill={c} transform={`rotate(${r1((i * 360) / n + k * 16)})`} />)}</g>)}</g>
);
/** The Intern, eyes closed: used where the day is quiet. */
export const Resting = () => (
  <><path d="M285 171h30v16h-30z" fill="#0b0c0e" /><path d="M289 179q4 4 8 0M303 179q4 4 8 0" stroke="#c6ff00" strokeWidth="2" fill="none" strokeLinecap="round" /></>
);
