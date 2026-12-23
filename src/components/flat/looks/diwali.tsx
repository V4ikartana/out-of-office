import { Diyas, Diya, Burst, Toran, Kandil, Rangoli, type LookArt } from "./props";

const look: LookArt = {
  front: ({ night }) => (
    <>
 {night ? <><Burst x={262} y={62} r={26} c="#ffd67a"/><Burst x={340} y={92} r={18} c="#ff8fb0"/><Burst x={208} y={100} r={13} c="#8fe3ff"/></> : null}
 <Toran/>
 <Kandil x={345} y={262}/>
 <Diyas xs={[26,64,102,140,178]} y={203} s={.75}/>
 <Diyas xs={[34,66,98,130]} y={418} s={.62}/>
 <Diya x={96} y={575} s={.9}/><Diya x={238} y={588} s={.7}/>
 <Rangoli colours={["#ff4f7b","#ffc53d","#23b6a6","#fff3d8"]}/>
 <g transform="translate(334 190)"><path d="M-12 4L4-12" stroke="#c4cad2" strokeWidth="2"/><Burst x={5} y={-13} r={12} c="#ffe9a8"/></g></>
  ),
};
export default look;
