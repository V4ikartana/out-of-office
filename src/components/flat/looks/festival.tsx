import { Diyas, Plate, Toran, type LookArt } from "./props";

/** Any festival without a drawing of its own: marigolds, lamps and a plate of sweets. */
const look: LookArt = {
  front: () => (
    <>
      <Toran />
      <Diyas xs={[34, 66, 98, 130]} y={418} s={0.62} />
      <Diyas xs={[262, 346]} y={205} s={0.7} />
      <Plate w={22}><path d="M-14-4l7-10 7 10zM0-4l7-10 7 10z" fill="#f2c14e" /><path d="M-7-13l7-9 7 9z" fill="#ffd98a" /></Plate>
    </>
  ),
};
export default look;
