import { Garland, Rangoli, range, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 <g transform="translate(248 206)"><path d="M0 0V-66" stroke="#c98b4c" strokeWidth="3"/><path d="M-36-60Q0-98 36-60Q0-50-36-60z" fill="#e0b04a"/><path d="M-36-60Q0-98 36-60M0-84V-55M-18-75l-4 17M18-75l4 17" stroke="#a5722e" strokeWidth="1.6" fill="none"/></g>
 <path d="M280 167q-2-18 6-14l5-11 9 9 9-9 5 11q8-4 6 14z" fill="#ffd23f"/><circle cx="300" cy="160" r="3" fill="#b3302a"/>
 <Garland from={6} to={384} y={217} n={6} dip={11}/>
 <Rangoli x={262} y={626} r={42} n={14} colours={["#ff7a1a","#ffcf33","#fff8ea","#e2483d","#8f3f97"]}/>
 <g transform="translate(98 577)"><path d="M-34-2Q-6-14 34-3 4 6-34-2z" fill="#4f9a3a"/><path d="M-34-2L34-3" stroke="#a9d977"/><path d="M-10-5q0-8 9-8t9 8z" fill="#fff"/><circle cx="-18" cy="-5" r="3.4" fill="#ffb52e"/><circle cx="15" cy="-6" r="3.4" fill="#e2483d"/><circle cx="23" cy="-5" r="3" fill="#7a4419"/></g>
 <g><rect x="216" y="294" width="80" height="46" fill="#8fd0e8"/><path d="M216 322h80v18h-80z" fill="#2f86a8"/><path d="M222 322q30 9 60 0l8-16q0 22-16 23h-38q-10 0-14-7z" fill="#5b3216"/>{range(6).map(i=><g key={i}><circle cx={236+i*8} cy="314" r="2.6" fill="#7a4a2c"/><path d={`M${234+i*8} 317h5v6h-5z`} fill="#fff"/><path d={`M${238+i*8} 319l-5 12`} stroke="#e0b04a" strokeWidth="1.2"/></g>)}</g></>
  ),
};
export default look;
