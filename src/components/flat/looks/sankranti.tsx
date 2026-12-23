import { Kite, Plate, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 <Kite x={226} y={66} c="#ff5a3c" d="#ffc53d" a={-14} to={[288,186]}/><Kite x={286} y={48} c="#c6ff00" d="#1f7a5c" a={8} s={.85} to={[312,186]}/><Kite x={334} y={104} c="#ff5fa2" d="#8f7bff" a={18} s={.95} to={[320,186]}/><Kite x={258} y={112} c="#fff3d8" d="#38c6e8" a={-24} s={.6}/>
 <g transform="translate(300 192)"><path d="M18-4h12v12h-12z" fill="#ff5fa2"/><path d="M15-7h18v4h-18zM15 6h18v4h-18z" fill="#c98b4c"/></g>
 <Plate>{[[-12,-8],[0,-8],[12,-8],[-6,-17],[6,-17],[0,-25]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r="6.4" fill="#c98b4c"/><circle cx={x-2} cy={y-2} r="1" fill="#fff3d8"/><circle cx={x+2} cy={y+1} r="1" fill="#fff3d8"/></g>)}</Plate>
 <g transform="translate(150 316)"><Kite x={0} y={0} c="#ff5a3c" d="#ffc53d" a={12} s={.85}/></g></>
  ),
};
export default look;
