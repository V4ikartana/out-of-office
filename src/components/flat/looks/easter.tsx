import { Lily, Egg, Plate, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 <Egg x={30} y={204} c="#ff8fb0" d="#fff" s={.8}/><Egg x={54} y={204} c="#8fe3ff" d="#ff5fa2" s={.8}/><Egg x={78} y={204} c="#ffc53d" d="#fff" s={.8}/><Egg x={102} y={204} c="#b9a7ff" d="#fff" s={.8}/>
 <g><path d="M289 168q-10-34 0-38 10 6 6 38z" fill="#f1f3f5"/><path d="M311 168q10-34 0-38-10 6-6 38z" fill="#f1f3f5"/><path d="M290 162q-4-22 0-25 4 5 2 25zM310 162q4-22 0-25-4 5-2 25z" fill="#ff9ab0"/></g>
 <Lily x={356} y={189} s={.9}/>
 <Egg x={26} y={419} c="#ff5fa2" d="#ffc53d" s={.7}/><Egg x={356} y={360} c="#ffc53d" d="#ff5fa2" s={.65}/><Egg x={224} y={419} c="#8fe3ff" d="#fff" s={.75}/><Egg x={350} y={634} c="#c6ff00" d="#1f7a5c" s={.8}/>
 <Plate><path d="M-17-5q0-13 17-13t17 13z" fill="#c9772f"/><path d="M-9-15l18 9M9-15l-18 9" stroke="#fff3d8" strokeWidth="3"/></Plate>
 {[[226,86],[262,60],[330,92]].map(([x,y],i)=><g key={i} transform={`translate(${x} ${y})`} fill={["#ff8fb0","#ffc53d","#b9a7ff"][i]}><path d="M0 0q-13-15-16-3t16 7q13 5 16-4t-16 0z"/><path d="M0-2V7" stroke="#26303c" strokeWidth="1.6"/></g>)}</>
  ),
};
export default look;
