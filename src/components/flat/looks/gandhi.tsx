import { Lily, range, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <>
 <g transform="translate(102 402) scale(.62)"><path d="M-36 24h84v5h-84z" fill="#7a4a2c"/><path d="M-10 24V-2M40 24V8" stroke="#7a4a2c" strokeWidth="5"/><circle cx="-10" cy="-2" r="23" fill="none" stroke="#c98b4c" strokeWidth="4"/>{range(8).map(i=><path key={i} d="M-10-2V-24" stroke="#c98b4c" strokeWidth="2" transform={`rotate(${i*45} -10 -2)`}/>)}<circle cx="-10" cy="-2" r="4" fill="#7a4a2c"/><path d="M-9-25L40 6M-9 21L40 9" stroke="#fff" strokeWidth="1"/><path d="M34 3h12v9h-12z" fill="#f6f2e6"/></g>
 <g transform="translate(150 318)"><path d="M-22-16h44v32h-44z" fill="#f6f2e6" stroke="#7a5630" strokeWidth="2.5"/><g fill="none" stroke="#26303c" strokeWidth="2.4"><circle cx="-8" r="6.5"/><circle cx="8" r="6.5"/><path d="M-1.5-1q1.5-2 3 0M-14.5-1l-4-2M14.5-1l4-2"/></g></g>
 <g fill="#fbfaf5"><path transform="translate(246 86)" d="M-24 4q14 2 20-6-4-16-16-20 18-2 26 14 10 0 14 6l6 2-6 2q-6 12-22 10-12 0-22-8z"/><path transform="translate(314 66) scale(.7)" d="M-24 4q14 2 20-6-4-16-16-20 18-2 26 14 10 0 14 6l6 2-6 2q-6 12-22 10-12 0-22-8z"/></g>
 <g transform="translate(284 600)"><path d="M0 34L-4-28" stroke="#c98b4c" strokeWidth="3"/><path d="M-8 34L0 6 8 34z" fill="#e0b04a"/></g>
 <g transform="translate(236 562)"><path d="M-8 22h16v4h-16z" fill="#f6f2e6"/></g><Lily x={98} y={559} s={.7}/></>
  ),
};
export default look;
