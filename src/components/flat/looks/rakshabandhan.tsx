import { Diya, Garland, Gift, Plate, range, type LookArt } from "./props";

const Rakhi = ({ x, y, s, c, d }: { x: number; y: number; s: number; c: string; d: string }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    {range(12).map((i) => <ellipse key={i} cy="-12" rx="4" ry="7" fill={i % 2 ? c : d} transform={`rotate(${i * 30})`} />)}
    <circle r="9" fill="#ffd67a" /><circle r="5.5" fill={c} /><circle r="2.4" fill="#fff" />
  </g>
);
/** Raksha Bandhan: a big rakhi across the roof, and the Intern got one too. */
const look: LookArt = {
  front: () => (
    <>
      <Garland from={6} to={384} y={217} n={6} dip={13} />
      <path d="M176 120q26-22 52-8t52-6 74 12" stroke="#e2483d" strokeWidth="4" fill="none" />
      <path d="M176 120q26-22 52-8t52-6 74 12" stroke="#ffc53d" strokeWidth="1.8" strokeDasharray="4 5" fill="none" />
      <path d="M176 120l-8 11M176 120l-1 14M354 118l8 11M354 118l1 14" stroke="#ffc53d" strokeWidth="3" strokeLinecap="round" />
      <g className="fx-sway"><Rakhi x={254} y={108} s={1.7} c="#d81e5b" d="#ff9d1e" /></g>
      <path d="M322 191q8 5 14 1" stroke="#e2483d" strokeWidth="3" fill="none" />
      <Rakhi x={329} y={193} s={0.42} c="#23b6a6" d="#ffc53d" />
      <Gift x={228} y={419} w={22} h={18} c="#8f7bff" d="#ffd67a" />
      <g transform="translate(258 416)"><path d="M-17-3h34l-5 6h-24z" fill="#e0b04a" /><circle cx="-8" cy="-6" r="3.6" fill="#c0392b" /><circle cx="0" cy="-6" r="3.6" fill="#fff3d8" /></g>
      <Diya x={267} y={413} s={0.45} />
      <Plate>
        <path d="M-16-4l7-10 7 10zM-2-4l7-10 7 10z" fill="#f2c14e" /><path d="M-9-4l7-10 7 10z" fill="#ffd98a" />
        <path d="M-10-11h2M-3-11h2M4-11h2" stroke="#7da650" strokeWidth="2" strokeLinecap="round" />
      </Plate>
    </>
  ),
};
export default look;
