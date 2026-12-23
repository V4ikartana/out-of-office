import { Diyas, Diya, Plate, range, type LookArt } from "./props";

const look: LookArt = {
  back: () => (
    <g><path d="M196 230v-52h118v52z" fill="#e8b84a"/><path d="M204 178v-14h102v14z" fill="#f5cf6a"/><path d="M228 164q-6-34 27-46 33 12 27 46z" fill="#ffd86f"/><path d="M255 118V100" stroke="#ffd86f" strokeWidth="3"/><circle cx="255" cy="102" r="3.4" fill="#ffe9a8"/>{[206,304].map(x=><g key={x}><path d={`M${x-10} 164q-2-14 10-20 12 6 10 20z`} fill="#ffd86f"/><path d={`M${x} 144v-8`} stroke="#ffd86f" strokeWidth="2"/></g>)}{range(5).map(i=><path key={i} d={`M${206+i*22} 230v-32q7-11 14 0v32z`} fill="#8a5a1c"/>)}{range(12).map(i=><circle key={i} cx={204+i*9.3} cy="178" r="1.7" fill="#fff"/>)}</g>
  ),
  front: () => (
    <>
 <Diyas xs={[34,66,98,130,162]} y={203} s={.7}/>
 {range(42).map(i=><circle key={i} cx={6+i*9.2} cy={215+4*Math.abs(Math.sin(i*.52))} r="2.4" fill={["#ffe9a8","#ffb52e"][i%2]}/>)}
 <Plate w={30}>{range(5).map(i=><ellipse key={i} cx="-10" cy={-6-i*3.2} rx="13" ry="3" fill={i%2?"#e8c48a":"#d9a860"}/>)}<path d="M8-4l-2-16h20l-2 16z" fill="#c4cad2"/><ellipse cx="16" cy="-20" rx="10" ry="3" fill="#e0962e"/></Plate>
 <Diya x={236} y={588} s={.75}/><Diyas xs={[34,66,98,130]} y={418} s={.62}/></>
  ),
};
export default look;
