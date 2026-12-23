import { Garland, Kite, Plate, range, TRICOLOUR, type LookArt } from "./props";

const look: LookArt = {
  ownMoon: true,
  front: () => (
    <>
 <path d="M246 206V44" stroke="#e8e2d2" strokeWidth="4"/><circle cx="246" cy="42" r="4" fill="#ffd67a"/>
 <g transform="translate(248 48)">{TRICOLOUR.map((c,i)=><path key={c} d={`M0 ${i*17}q22-7 43 0t43 0v17q-22 7-43 0t-43 0z`} fill={c}/>)}<g transform="translate(43 25.5)" stroke="#000080" fill="none"><circle r="7" strokeWidth="1.3"/>{range(24).map(i=><path key={i} d="M0 0V-7" strokeWidth=".45" transform={`rotate(${i*15})`}/>)}</g></g>
 <Garland from={6} to={384} y={217} n={6} dip={11}/>
 {range(16).map(i=><ellipse key={i} cx={258+(i*37)%116} cy={108+(i*23)%44} rx="3" ry="1.8" fill={i%2?"#ff9d1e":"#ffcf33"} transform={`rotate(${i*31} ${258+(i*37)%116} ${108+(i*23)%44})`}/>)}
 <path d="M320 198q15-3 6-19" stroke="#f1f3f5" strokeWidth="5" fill="none" strokeLinecap="round"/>
 <g transform="translate(152 316)"><Kite x={0} y={0} c="#ff9933" d="#f7f5ee" a={14} s={.8}/></g><g transform="translate(340 326)"><Kite x={0} y={0} c="#138808" d="#f7f5ee" a={-12} s={.8}/></g>
 <Plate>{[-10,2,12].map((x,i)=><circle key={i} cx={x} cy={i===1?-14:-7} r="7" fill="none" stroke="#ff9d1e" strokeWidth="3.4"/>)}</Plate></>
  ),
};
export default look;
