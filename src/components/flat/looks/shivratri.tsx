import { Diyas, Diya, Resting, type LookArt } from "./props";

const look: LookArt = {
  ownMoon: true,
  back: () => (
    <g><path d="M150 230l60-84 26 30 52-104 34 60 18-22 70 120z" fill="#5d7396"/><path d="M288 72l-24 48 14-6 9 10 10-9 12 12 9-6z" fill="#eef3fa"/><path d="M210 146l-14 20 10-3 6 6 8-8z" fill="#eef3fa"/></g>
  ),
  front: ({ night }) => (
    <>
 {night ? <path d="M344 40a20 20 0 1 0 17 32 17 17 0 1 1-17-32z" fill="#fdf3d0"/> : null}
 <Diyas xs={[34,66,98,130]} y={203} s={.7}/>
 <g transform="translate(350 206)"><path d="M0 0V-58" stroke="#e0b04a" strokeWidth="3"/><path d="M0-58q-13 0-13-20 6 3 7 9M0-58q13 0 13-20-6 3-7 9M0-54V-84l-3.5 7M0-84l3.5 7" fill="none" stroke="#e0b04a" strokeWidth="2.8" strokeLinecap="round"/><path d="M-9-42l18 12v-12l-18 12z" fill="#b3302a" stroke="#f3d9a8"/></g>
 <Diya x={98} y={575} s={.9}/><Diya x={234} y={588} s={.7}/>
 <Resting/></>
  ),
};
export default look;
