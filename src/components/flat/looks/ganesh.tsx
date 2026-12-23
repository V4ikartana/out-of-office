import { Toran, Dhol, Plate, range, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 <Toran/>
 {["#ff5fa2","#ffc53d","#8f7bff","#ff7a3c","#38c6e8"].map((c,i)=><path key={c} transform={`translate(${222+i*33} ${60+(i%2)*30}) rotate(${i*23})`} d="M-4-3q8-8 10 2t-10 6z" fill={c}/>)}
 <g transform="translate(242 592)"><path d="M-31 0V-52Q-31-82 0-82T31-52V0z" fill="#ffc53d"/><path d="M-25 0V-50Q-25-74 0-74T25-50V0z" fill="#b3302a"/>{range(11).map(i=>{const a=Math.PI*(1+i/10);return <circle key={i} cx={Math.cos(a)*29} cy={-50+Math.sin(a)*28} r="3.6" fill={i%2?"#ff9d1e":"#fff3d8"}/>})}
  <path d="M-22 0q0-16 22-16t22 16z" fill="#ffb52e"/><ellipse cy="-20" rx="14" ry="13" fill="#f2a27a"/><path d="M-13-24q13 9 26 0v5q-13 9-26 0z" fill="#ffe08a"/><path d="M-10-42q-14-5-13 6t13 6zM10-42q14-5 13 6t-13 6z" fill="#f2a27a"/><circle cy="-38" r="12" fill="#f7b48e"/><path d="M-3-36q-3 12 2 17t8 0q1-4-3-4" stroke="#f7b48e" strokeWidth="6" fill="none" strokeLinecap="round"/><path d="M-11-46q0-6 3-6 1-6 8-13 7 7 8 13 3 0 3 6-11-4-22 0z" fill="#ffd23f"/><circle cy="-54" r="2" fill="#b3302a"/><circle cx="-5" cy="-39" r="1.5" fill="#26303c"/><circle cx="5" cy="-39" r="1.5" fill="#26303c"/><path d="M0-47v5" stroke="#b3302a" strokeWidth="2"/></g>
 <Plate>{[[-13,0],[0,0],[13,0],[-6,-12],[7,-12]].map(([x,y],i)=><path key={i} transform={`translate(${x} ${y-4})`} d="M-7 0q-2-7 7-14 9 7 7 14z" fill="#fbf4e4" stroke="#e0cfa8"/>)}</Plate>
 <Dhol/>
 <path d="M279 168q0-15 21-15t21 15l-4 3h-34z" fill="#ff7a1a"/><path d="M300 153q14-10 18-18-14 2-18 18z" fill="#ffc53d"/></>
  ),
};
export default look;
