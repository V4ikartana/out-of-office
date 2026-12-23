import { Diyas, Plate, Rangoli, Toran, type LookArt } from "./props";

/** Gudi Padwa: the gudi (silk, neem, sugar garland, upturned pot) raised on the terrace. */
const look: LookArt = {
  front: () => (
    <>
      <Toran />
      <path d="M232 206L246 58" stroke="#b98a4a" strokeWidth="4" strokeLinecap="round" />
      <g transform="translate(245 74)">
        <g className="fx-sway">
          <path d="M-15 0Q0-7 15 0L22 54Q12 46 6 56 0 46-7 57-12 47-22 55z" fill="#d81e5b" />
          <path d="M-15 0L-22 55l7-5L-9-2zM15 0l7 54-7-5L9-2z" fill="#ffc53d" />
          <path d="M-5-4l-4 56M4-4l4 55" stroke="#a8123f" strokeWidth="1.6" />
        </g>
        <path d="M-12-2q-8 14 2 26M12-2q9 12 1 25" stroke="#4f9a3a" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 5" fill="none" />
        <path d="M-10-2Q0 26 11-2" stroke="#fff8ea" strokeWidth="4.5" strokeLinecap="round" strokeDasharray="0.5 5.5" fill="none" />
      </g>
      <g transform="translate(246 60)"><path d="M-11-3h22l-3-16q-8-5-16 0z" fill="#c9793a" /><path d="M-13-3h26v4h-26z" fill="#e39a55" /><path d="M-5-16q-2 5-2 11" stroke="#f0bd85" strokeWidth="2" fill="none" /></g>
      <Rangoli colours={["#ff7a1a", "#ffcf33", "#e2483d", "#fff8ea"]} />
      <Diyas xs={[216, 258]} y={418} s={0.62} />
      <Plate w={22}>
        <circle r="7" cx="-8" cy="-7" fill="#e8b45c" /><circle r="7" cx="7" cy="-7" fill="#e8b45c" /><circle r="7" cx="0" cy="-14" fill="#f0c678" />
        <path d="M-12-8h8M3-8h8M-4-15h8" stroke="#b97f2a" strokeWidth="1.4" />
      </Plate>
      <g transform="translate(300 168)"><path d="M-22 2Q-24-14 0-15T22 2z" fill="#ff7a1a" /><path d="M-20-2Q0-12 20-2M-16-8Q0-15 17-7" stroke="#ffc53d" strokeWidth="2.4" fill="none" /><path d="M20-4q11 4 7 15" stroke="#ff7a1a" strokeWidth="5" fill="none" strokeLinecap="round" /></g>
    </>
  ),
};
export default look;
