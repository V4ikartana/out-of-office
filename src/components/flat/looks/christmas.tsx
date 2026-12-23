import { Gift, Plate, range, STAR, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 {range(34).map(i=>{const h=(n:number)=>{const v=Math.sin(i*n+2.3)*43758.5;return v-Math.floor(v)};return <circle key={i} cx={208+h(12.9)*176} cy={24+h(78.2)*150} r={1.2+h(5.1)*1.8} fill="#fff" opacity=".9"/>})}
 <path d="M2 211V205C30 196 60 198 90 203S150 199 180 203 230 197 262 202 330 198 388 204V211q-10 8-18 1-10 9-22 0-14 10-26 0-12 7-24 0-14 11-28 0-12 7-24 0-14 9-26 0-12 8-24 0-14 11-28 0-12 7-24 0-14 9-26 0-12 7-24 0-14 10-28 0-12 7-24 0-14 8-28 0z" fill="#fff"/>
 {range(32).map(i=><g key={i}><circle cx={10+i*12} cy={221+5*Math.sin(i*.8)} r="3" fill={["#ff4f4f","#ffd23f","#3fd06f","#4fb8ff"][i%4]}/></g>)}
 <g transform="translate(296 634)"><path d="M-5 0v-12h10v12z" fill="#7a4419"/><path d="M-32-10L0-52 32-10zM-26-34L0-72 26-34zM-19-58L0-92 19-58z" fill="#1f8a4a"/><path transform="translate(0 -94) scale(2)" d={STAR} fill="#ffd23f"/>{[[-14,-18],[6,-22],[18,-14],[-8,-42],[10,-46],[0,-66]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="3.6" fill={["#ff4f4f","#ffd23f","#4fb8ff"][i%3]}/>)}</g>
 <Gift x={232} y={635} c="#e2483d" d="#fff"/><Gift x={346} y={635} h={17} c="#4fb8ff" d="#ffd23f"/>
 {[216,238,260].map((x,i)=><g key={x} transform={`translate(${x} 364)`}><path d="M-6 0h12v18q0 4 6 5 5 2 2 7h-14q-6 0-6-6z" fill={["#e2483d","#1f8a4a","#e2483d"][i]}/><path d="M-7-1h14v6h-14z" fill="#fff"/></g>)}
 <path d="M280 167q2-24 26-26 16 2 20 22l-6 1q-4-8-9-8 8 6 8 11z" fill="#e2483d"/><path d="M277 164h46v7h-46z" fill="#fff"/><circle cx="325" cy="166" r="5" fill="#fff"/>
 <Plate><path d="M-17-5q0-19 17-19t17 19z" fill="#5b3216"/><path d="M-15-14q4-10 15-10t15 10q-5 5-8 0-4 6-7 0-4 5-7 0-4 5-8 0z" fill="#fff"/><circle cx="-2" cy="-26" r="2.6" fill="#e2483d"/><circle cx="3" cy="-27" r="2.6" fill="#e2483d"/></Plate></>
  ),
};
export default look;
