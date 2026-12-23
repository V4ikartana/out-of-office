import { Diyas, Diya, Garland, Kandil, Gift, Plate, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 <Kandil x={345} y={262}/><Garland from={6} to={384} y={217} n={6} dip={13}/><Diyas xs={[26,64,102,140,178]} y={203} s={.75}/>
 <g transform="translate(240 588)"><ellipse rx="31" ry="6" fill="#e0b04a"/><ellipse cy="-1.5" rx="26" ry="4" fill="#ffe08a"/><circle cx="-15" cy="-4" r="4.5" fill="#d3222a"/><circle cx="16" cy="-5" r="4.5" fill="#fbf4e4"/><circle cx="21" cy="-3" r="4" fill="#ffb52e"/><Diya x={0} y={-3} s={.75}/></g>
 <Plate>{[[-13,-8],[0,-8],[13,-8],[-6,-18],[7,-18]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="6.6" fill={i%2?"#ffb52e":"#ff9d1e"}/>)}</Plate>
 <path d="M300 170v5" stroke="#d3222a" strokeWidth="4" strokeLinecap="round"/>
 <Diyas xs={[34,66,98,130]} y={418} s={.62}/>
 <Gift x={236} y={419} w={22} h={19} c="#ff5fa2" d="#ffd67a"/><Gift x={262} y={419} w={22} h={19} c="#8f7bff" d="#ffd67a"/></>
  ),
};
export default look;
