import { Burst, range, type LookArt } from "./props";

const look: LookArt = {
  ownMoon: "always",
  front: ({ night, year }) => (
    <>
 {night ? <><Burst x={232} y={66} r={20} c="#ff8fb0"/><Burst x={318} y={118} r={20} c="#8fe3ff"/><Burst x={262} y={116} r={12} c="#c6ff00"/><Burst x={366} y={104} r={13} c="#ffb52e"/></> : null}
 <text x="312" y="80" textAnchor="middle" fontSize="42" fontWeight="900" letterSpacing="-1" fill="#ffd67a">{year}</text>
 {range(17).map(i=><g key={i}><path d={`M${8+i*23} 214v${4+(i%3)*4}`} stroke="#efe6d1"/><path transform={`translate(${8+i*23} ${222+(i%3)*4})`} d="M0-5l1.6 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.3 1.8.8-3.6-2.7-2.4 3.6-.4z" fill={["#ffd67a","#fff3d8","#c6ff00"][i%3]}/></g>)}
 <g transform="translate(158 312)"><circle r="17" fill="#f6f2e6" stroke="#1b2210" strokeWidth="3"/><path d="M0 0V-11M0 0L-3-8" stroke="#1b2210" strokeWidth="2.4" strokeLinecap="round"/></g>
 {[34,62].map((x)=><g key={x} transform={`translate(${x} 206) scale(.62)`}><path d="M-6-26h12q0 12-6 13-6-1-6-13z" fill="#ffe9a8" opacity=".95"/><path d="M0-13V-1M-5-1h10" stroke="#fff" strokeWidth="1.8"/><circle cx="-2" cy="-29" r="1.2" fill="#fff"/><circle cx="2" cy="-33" r="1.2" fill="#fff"/></g>)}
 <path d="M288 166l12-24 12 24z" fill="#8f7bff"/><path d="M292 158l14-5" stroke="#ffd67a" strokeWidth="3"/><circle cx="300" cy="141" r="4" fill="#ffd67a"/>
 <g transform="translate(322 186)"><path d="M0-2l22-9v14z" fill="#ff5fa2"/><path d="M25-9l8-5M27-3h9M25 4l8 5" stroke="#ffd67a" strokeWidth="2" strokeLinecap="round"/></g></>
  ),
};
export default look;
