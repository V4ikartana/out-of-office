import { Fanous, Plate, STAR, type LookArt } from "./props";

/** Eid ul-Fitr: the thin moon, lanterns, and seviyan on the counter. */
const look: LookArt = {
  ownMoon: true,
  back: () => (
    <g fill="#8f86c9" opacity=".42">
      <path d="M196 212v-52q0-24 26-34 26 10 26 34v52z" />
      <path d="M221 128v-12h2v12z" />
      <path d="M172 212v-88l6-12 6 12v88zM260 212v-88l6-12 6 12v88z" />
    </g>
  ),
  front: ({ night }) => (
    <>
      {night ? (
        <><path d="M340 34a28 28 0 1 0 25 41 25 25 0 1 1-25-41z" fill="#fdf3d0" /><path transform="translate(352 54) scale(1.3)" d={STAR} fill="#fdf3d0" /></>
      ) : null}
      <path d="M6 210Q100 228 195 211T384 210" stroke="#e0b04a" strokeWidth="1.5" fill="none" />
      {[24, 62, 100, 138, 176, 214, 252, 338, 372].map((x, i) => (
        <g key={x} transform={`translate(${x} ${i % 2 ? 226 : 221})`}>
          {i % 2 ? <path d="M3-7a7 7 0 1 0 5 11A6.4 6.4 0 1 1 3-7z" fill="#ffe9a8" /> : <path d={STAR} fill="#ffd67a" transform="scale(1.2)" />}
        </g>
      ))}
      <Fanous x={166} y={250} c="#23b6a6" s={0.62} l={12} />
      <Fanous x={226} y={250} c="#ff7a5c" s={0.62} l={12} />
      <Plate w={22}>
        <path d="M-15-4q2-12 15-12t15 12z" fill="#fff3d8" />
        <path d="M-11-8q5-6 10 0t11 0M-8-11q5-4 9 0t7-1" stroke="#d99a3d" strokeWidth="1.6" fill="none" />
        <circle cx="-4" cy="-14" r="1.8" fill="#7da650" /><circle cx="5" cy="-13" r="1.8" fill="#b3302a" />
      </Plate>
      <g transform="translate(262 418)"><path d="M-10 0v-14q10-10 20 0v14z" fill="#e0b04a" /><path d="M-2-20h4v5h-4z" fill="#e0b04a" /><path d="M-6-11h12M-6-6h12" stroke="#8a6420" strokeWidth="1.5" /></g>
      <path d="M282 162q18-14 36 0v5h-36z" fill="#f4f2ea" /><path d="M282 164h36" stroke="#d6cfb8" strokeWidth="2" strokeDasharray="2 3" />
    </>
  ),
};
export default look;
