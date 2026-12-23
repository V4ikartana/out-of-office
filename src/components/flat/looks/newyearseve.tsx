import { Burst, range, type LookArt } from "./props";

/** The digits that change at midnight, and the ones that stay: 2026 to 2027 gives "202", "6", "7". */
const turning = (year: number) => {
  const [now, next] = [String(year), String(year + 1)];
  let same = 0;
  while (same < now.length && now[same] === next[same]) same++;
  return { stay: now.slice(0, same), from: now.slice(same), to: next.slice(same) };
};

/** The last hours of the year: its number half turned over, everything set out and nothing opened yet. */
const look: LookArt = {
  ownMoon: "always",
  front: ({ night, year }) => {
    const { stay, from, to } = turning(year);
    const w = 27, left = 312 - (4 * w) / 2, tile = left + stay.length * w, tw = from.length * w + 4;
    const digits = { textAnchor: "middle", fontSize: 42, fontWeight: 900, letterSpacing: "-1" } as const;
    return (
      <>
        {night ? <><Burst x={226} y={58} r={12} c="#8fe3ff" /><Burst x={374} y={96} r={10} c="#ff8fb0" /></> : null}
        <text x={left + (stay.length * w) / 2} y="80" {...digits} fill="#ffd67a">{stay}</text>
        <clipPath id="nye-tile"><rect x={tile} y="42" width={tw} height="48" rx="6" /></clipPath>
        <g clipPath="url(#nye-tile)">
          <rect x={tile} y="42" width={tw} height="48" fill="#14161c" />
          <text x={tile + tw / 2} y="66" {...digits} fill="#ffd67a">{from}</text>
          <rect x={tile} y="68" width={tw} height="22" fill="#c6ff00" />
          <text x={tile + tw / 2} y="102" {...digits} fill="#14161c">{to}</text>
        </g>
        <path d="M4 209q28 22 56 2t56 0 56 0 56 0 56 0 56 0 46-2" fill="none" stroke="#8f7bff" strokeWidth="2.5" />
        <path d="M4 211q24-12 52 4t58 0 56 0 56 0 56 0 56 0 48-4" fill="none" stroke="#ffd67a" strokeWidth="2" />
        <g transform="translate(158 312)"><circle r="17" fill="#f6f2e6" stroke="#1b2210" strokeWidth="3" /><path d="M0 0V-12M0 0L-3.5-7" stroke="#1b2210" strokeWidth="2.4" strokeLinecap="round" /><path d="M0 0L-10 7" stroke="#e5484d" strokeWidth="1.3" /></g>
        <g transform="translate(352 300)">
          <path d="M0-91V-15" stroke="#efe6d1" />
          <circle r="28" fill="#c9d3ff" opacity=".12" />
          <circle r="15" fill="#aeb9e8" />
          <path d="M-15 0h30M-13-7h26M-13 7h26M0-15v30M-7-13q-5 13 0 26M7-13q5 13 0 26" stroke="#5b659c" strokeWidth="1" fill="none" />
          {range(6).map((i) => <path key={i} className="fx-twinkle" d={`M${[-9, -3, 4, 9, -5, 5][i]} ${[-4, -10, -4, 3, 4, 10][i]}h3v3h-3z`} fill={["#fff", "#ff8fb0", "#c6ff00"][i % 3]} />)}
        </g>
        <g transform="translate(40 206)"><path d="M-13-20h26l-3 20h-20z" fill="#9fb2c4" /><path d="M-13-20h26l-.7 5h-24.6z" fill="#dce7ef" /><path d="M-3-20l3-22h6l3 22z" fill="#2f6b45" transform="rotate(9)" /><path d="M0-42h6v9H-1z" fill="#ffd67a" transform="rotate(9)" /></g>
        {[66, 82].map((x) => <g key={x} transform={`translate(${x} 206) scale(.62)`}><path d="M-6-26h12q0 12-6 13-6-1-6-13z" fill="#fff" opacity=".45" /><path d="M0-13V-1M-5-1h10" stroke="#fff" strokeWidth="1.8" /></g>)}
        <path d="M288 166l12-24 12 24z" fill="#c6ff00" /><path d="M292 158l14-5" stroke="#14161c" strokeWidth="3" /><circle cx="300" cy="141" r="4" fill="#ffd67a" />
        <g transform="translate(116 577)"><path d="M-24-12h48q-3 14-24 14t-24-14z" fill="#8f7bff" /><path d="M-19-12l5-10 7 10 4-13 7 13 6-11 6 11z" fill="#ffc53d" /></g>
      </>
    );
  },
};
export default look;
