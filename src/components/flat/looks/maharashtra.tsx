import { Toran, Dhol, Plate, type LookArt } from "./props";

const look: LookArt = {
  back: () => (
    <g><path d="M150 230l46-70 22 18 34-62h16l8 14h20l8-14h18l30 58 40-40v140z" fill="#3c6b4a" opacity=".75"/><path d="M250 116v-12h6v5h6v-5h6v5h6v-5h6v5h6v-5h6v5h6v-5h6v5h6v-5h6v12z" fill="#5a4636"/><path d="M276 106V76" stroke="#5a4636" strokeWidth="2.5"/><path d="M277 76l28 5-18 6 18 7-28 5z" fill="#ff7a1a"/></g>
  ),
  front: () => (
    <>
 <Toran/>
 <path d="M280 170q0-17 20-17t20 17z" fill="#ffc53d"/><path d="M274 168h52v4.5h-52z" fill="#e0a51f"/><path d="M297 153h6v15h-6z" fill="#e0a51f"/>
 <Dhol/>
 <Plate><path d="M-17-10h28v6h-28z" fill="#d9964a"/><path d="M-13-10q0-9 10-9t10 9z" fill="#ffb52e"/><path d="M-17-12q0-14 14-14t14 14q-4-6-14-6t-14 6z" fill="#e0a869"/><path d="M14-4l-2-15h12l-2 15z" fill="#c9702f" opacity=".95"/><path d="M12-19h12v4h-12z" fill="#f3d9a8"/></Plate>
 <g transform="translate(150 312) rotate(35)"><path d="M-3-6h6v34h-6z" fill="#c98b4c"/><path d="M-11-16h22v11h-22z" fill="#c4cad2"/></g></>
  ),
};
export default look;
