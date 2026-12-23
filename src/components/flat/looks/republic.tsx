import { Pennants, range, TRICOLOUR, type LookArt } from "./props";

const Jet = ({ x, y, c }: { x: number; y: number; c: string }) => (
  <g><path d={`M${x} ${y}Q${x - 50} ${y + 3} 196 ${y + 30}`} stroke={c} strokeWidth="9" strokeLinecap="round" fill="none" opacity=".88" /><path d={`M${x + 20} ${y - 3}l-16-1-10-9h5l11 7 4 1zM${x + 4} ${y - 1}l-10 9h5l11-7z`} fill="#26303c" /></g>
);
const look: LookArt = {
  front: () => (
    <>
 <Jet x={326} y={52} c="#ff9933"/><Jet x={344} y={70} c="#f7f5ee"/><Jet x={326} y={88} c="#138808"/>
 <Pennants colours={TRICOLOUR}/>
 <g><rect x="216" y="294" width="80" height="46" fill="#7fb6d6"/><path d="M216 328h80v12h-80z" fill="#c9a86a"/>{range(7).map(i=><g key={i} transform={`translate(${223+i*11} 330)`}><path d="M-3-12h6v9l1 7h-3l-1-6-1 6h-3l1-7z" fill="#26303c"/><circle cy="-15" r="2.6" fill="#7a4a2c"/><path d="M-3.5-17h7l-1-4h-5z" fill="#ff9933"/></g>)}</g>
 {TRICOLOUR.map((c, i) => <g key={c} transform={`translate(${34 + i * 22} 206)`}><path d="M-7 0l-2-11h18l-2 11z" fill="#a5532e"/>{[-5, 0, 5].map((k) => <circle key={k} cx={k} cy={-15 - (k ? 0 : 4)} r="5" fill={c}/>)}</g>)}
 <g transform="translate(300 181)"><path d="M20 14l10-24" stroke="#c4cad2" strokeWidth="2"/><path d="M30-10l5-11 5 11z" fill="#ff9933"/></g></>
  ),
};
export default look;
