import { Candle, Lily, Resting, type LookArt } from "./props";

const look: LookArt = {
  front: () => (
    <><Candle x={34} y={206} h={24} s={.62}/><Candle x={56} y={206} h={16} s={.62}/><Candle x={78} y={206} h={20} s={.62}/><Lily x={356} y={189}/><Candle x={98} y={576} h={18}/><Lily x={236} y={573} s={.8}/><Resting/></>
  ),
};
export default look;
