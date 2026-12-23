import { Diyas, Garland, Plate, type LookArt } from "./props";

const Feather = ({ x, y, s, a }: { x: number; y: number; s: number; a: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`}>
    <path d="M0 26Q-1 6 0-12" stroke="#c9b458" strokeWidth="2" fill="none" />
    <path d="M0 6Q-17-6-13-24 0-42 13-24 17-6 0 6z" fill="#2f9e6b" /><path d="M-9-6l-8 5M-11-12l-9 2M9-6l8 5M11-12l9 2" stroke="#2f9e6b" strokeWidth="2" strokeLinecap="round" />
    <ellipse cy="-19" rx="9" ry="10.5" fill="#d6a53a" /><ellipse cy="-18" rx="6.5" ry="8" fill="#23b6c9" /><path d="M-4.5-19q4.5-6 9 0-1 7-4.5 8-3.5-1-4.5-8z" fill="#1d2f8f" />
  </g>
);
/** Janmashtami: the dahi handi strung across the terrace, a peacock feather and a flute. */
const look: LookArt = {
  front: () => (
    <>
      <Garland from={6} to={384} y={217} n={6} dip={13} />
      <path d="M170 74Q258 106 372 66" stroke="#efe6d1" strokeWidth="2" fill="none" />
      {[190, 210, 306, 328, 350].map((x, i) => <path key={x} d={`M${x} ${[80, 85, 86, 81, 74][i]}l-5 13h10z`} fill={["#ff7a1a", "#ffcf33", "#2fa866", "#ff5fa2", "#ffcf33"][i]} />)}
      <g transform="translate(258 90)">
        <g className="fx-sway">
          <path d="M0 0L-13 20M0 0L13 20" stroke="#efe6d1" strokeWidth="1.8" />
          <path d="M-14 20h28l-3 6q12 8 7 20-6 11-18 11t-18-11q-5-12 7-20z" fill="#b4512a" />
          <path d="M-15 17h30v5h-30z" fill="#d97b4a" /><path d="M-12 17q3-7 8-4 4-6 8 0 6-2 8 4z" fill="#fdfaf0" />
          <path d="M-18 38q6-6 12 0t12 0 12 0" stroke="#ffd67a" strokeWidth="2.4" fill="none" /><path d="M-8 22q-1 8 1 11" stroke="#fdfaf0" strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </g>
      </g>
      <Feather x={330} y={154} s={0.62} a={24} />
      <path d="M212 415l56-9" stroke="#c98b4c" strokeWidth="5" strokeLinecap="round" /><path d="M226 413h.1M236 411h.1M246 410h.1M255 408.5h.1" stroke="#4a2c12" strokeWidth="2.6" strokeLinecap="round" /><path d="M218 414l-4 8M221 413l1 9" stroke="#e2483d" strokeWidth="2" strokeLinecap="round" />
      <Diyas xs={[34, 66, 98, 130]} y={418} s={0.62} />
      <Plate w={20}><path d="M-13-13h26q3 9-6 9h-14q-9 0-6-9z" fill="#b4512a" /><path d="M-12-13q4-8 9-4 4-6 8 0 6-1 7 4z" fill="#fdfaf0" /></Plate>
    </>
  ),
};
export default look;
