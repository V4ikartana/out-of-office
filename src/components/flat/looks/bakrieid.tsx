import { Fanous, STAR, type LookArt } from "./props";

const look: LookArt = {
  ownMoon: true,
  back: () => (
    <g fill="#071b2b" opacity=".85"><path d="M196 230v-44h18q2-30 26-40 24 10 26 40h18v44z"/><path d="M186 230v-94l5-14 5 14v94zM284 230V118l5-14 5 14v112z"/><path d="M239 146v-12h2v12z"/></g>
  ),
  front: ({ night }) => (
    <>
 {night ? <><path d="M344 40a27 27 0 1 0 22 42 22 22 0 1 1-22-42z" fill="#fdf3d0"/><path transform="translate(362 56) scale(1.5)" d={STAR} fill="#fdf3d0"/></> : null}
 {[[214,44],[238,92],[262,58],[292,38],[306,84],[276,112],[222,128],[322,120],[372,112],[348,134]].map(([x,y],i)=><path key={i} transform={`translate(${x} ${y}) scale(${.5+(i%3)*.25})`} d="M0-5l1.6 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.3 1.8.8-3.6-2.7-2.4 3.6-.4z" fill="#ffe9a8" opacity=".8"/>)}
 <Fanous x={164} y={236} c="#2fae8a" l={20} s={.95}/><Fanous x={332} y={240} c="#ff8a3c" l={24} s={.95}/><Fanous x={360} y={230} c="#8f7bff" l={14} s={.7}/><Fanous x={172} y={452} c="#ff5f7a" l={22} s={.8}/>
 {[28,60,92].map((x,i)=><Fanous key={x} x={x} y={186} c={["#ff8a3c","#2fae8a","#8f7bff"][i]} l={0} s={.56}/>)}
 <g transform="translate(98 576)"><path d="M-24-3h48l-6 4h-36z" fill="#efe6d1"/><path d="M-20-4q0-20 20-20t20 20z" fill="#f0b43c"/>{[[-9,-12],[2,-17],[10,-9],[-1,-8]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="3.2" fill={i%2?"#7a3f1c":"#d9672a"}/>)}<path d="M-4-22l4-5 4 5z" fill="#4f9a3a"/></g></>
  ),
};
export default look;
