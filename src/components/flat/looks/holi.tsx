import { Splat, Powder, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 <Powder x={238} y={118} c="#ff5fa2"/><Powder x={288} y={96} c="#ffc53d"/><Powder x={336} y={122} c="#8f7bff"/><Powder x={262} y={72} c="#3fd09a"/>
 <Splat x={150} y={310} r={14} c="#ff4f9a"/><Splat x={92} y={404} r={9} c="#ffc53d"/><Splat x={52} y={352} r={8} c="#38c6e8"/>
 <Splat x={340} y={318} r={17} c="#2fd08e"/><Splat x={318} y={350} r={8} c="#ffc53d"/><Splat x={252} y={400} r={10} c="#ff4f9a"/>
 <Splat x={150} y={510} r={13} c="#8f7bff"/><Splat x={92} y={612} r={11} c="#ff4f9a"/><Splat x={34} y={612} r={7} c="#2fd08e"/>
 <Splat x={300} y={545} r={12} c="#ff4f9a"/><Splat x={236} y={618} r={10} c="#ffc53d"/><Splat x={350} y={620} r={8} c="#8f7bff"/><Splat x={362} y={226} r={9} c="#ff4f9a"/><Splat x={6} y={470} r={9} c="#38c6e8"/>
 {["#ff4f9a", "#ffc53d", "#2fd08e", "#8f7bff"].map((c, i) => <g key={c} transform={`translate(${30 + i * 32} 206)`}><path d="M-13-3Q0-24 13-3z" fill={c}/><path d="M-15-4h30l-5 5h-20z" fill="#c98b4c"/></g>)}
 <g transform="translate(300 180)"><circle cx="-14" cy="-6" r="5" fill="#ff4f9a"/><circle cx="14" cy="9" r="5" fill="#ffc53d"/><circle cx="6" cy="20" r="4" fill="#2fd08e"/><path d="M22 10l36-12 2 6-36 12z" fill="#e2483d"/><path d="M58-3l8-3 1 4-8 3z" fill="#ffd67a"/><path d="M69-6q14-9 26-4M69-4q14-2 24 6" stroke="#38c6e8" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeDasharray="4 4"/></g></>
  ),
};
export default look;
