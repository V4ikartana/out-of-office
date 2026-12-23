import { Garland, Toran, Plate, type LookArt } from "./props";

const look: LookArt = {
  back: () => (
    <g transform="translate(250 206) scale(1.12)"><path d="M-19 0l4-62h30l4 62z" fill="#c2385f"/><path d="M-17-30h34v7h-34z" fill="#ffc53d"/><path d="M-15-58L-40-34M15-58L40-30" stroke="#c2385f" strokeWidth="9" strokeLinecap="round"/>{[-4,-3,-2,-1,1,2,3,4,5].map(i=><g key={i} transform={`translate(${i*10.5-(i>0?0:0)} -76) scale(.62)`}><circle r="10" fill="#c97a3c"/><path d="M-10-7l3-10 7 6 7-6 3 10z" fill="#ffc53d"/><path d="M-6 3q6-4 12 0" stroke="#26303c" strokeWidth="3" fill="none"/></g>)}<circle cy="-77" r="11" fill="#d98a48"/><path d="M-12-84l3-14 9 8 9-8 3 14z" fill="#ffd23f"/><path d="M-8-72q8-6 16 0" stroke="#26303c" strokeWidth="3" fill="none"/><circle cx="-4" cy="-79" r="1.8" fill="#fff"/><circle cx="4" cy="-79" r="1.8" fill="#fff"/></g>
  ),
  front: () => (
    <>
 {[[236,24],[250,32],[265,22]].map(([x,h])=><g key={x} transform={`translate(${x} 206)`}><path d={`M-9 0Q-14-${h*.5} 0-${h} 14-${h*.5} 9 0z`} fill="#ff7a1a"/><path d={`M-5 0Q-7-${h*.3} 0-${h*.62} 7-${h*.3} 5 0z`} fill="#ffd23f"/></g>)}
 <g transform="translate(276 180)"><path d="M4-22Q-16 0 4 22" fill="none" stroke="#c98b4c" strokeWidth="3.5"/><path d="M4-22L10 0 4 22" fill="none" stroke="#fff" strokeWidth="1"/><path d="M12 0H-22" stroke="#efe6d1" strokeWidth="2"/><path d="M-28 0l8-4v8z" fill="#c6ff00"/></g>
 <Toran/>
 {[30,48,66,84].map(x=><g key={x} transform={`translate(${x} 204)`} fill="#e0b04a"><path d="M0 0q-13-2-9-13 6 0 9 6 3-6 9-6 4 11-9 13z"/></g>)}
 <Plate>{[-12,0,12].map(x=><circle key={x} cx={x} cy="-8" r="7" fill="none" stroke="#ff9d1e" strokeWidth="3.4"/>)}</Plate>
 <Garland from={82} to={140} y={338} n={2} dip={6}/><Garland from={204} to={304} y={357} n={3} dip={6}/></>
  ),
};
export default look;
