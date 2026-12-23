import { Balloon, Gift, range, scatter, type LookArt } from "./props";

const PARTY = ["#ff5fa2", "#ffc53d", "#38c6e8", "#c6ff00", "#8f7bff", "#ff7a3c"];
/** One flag per letter as it's read, so names in any script stay whole. At most 18 fit. */
const letters = (name: string) => Array.from(new Intl.Segmenter().segment(name.toLocaleUpperCase("en-IN")), (s) => s.segment).slice(0, 18);

const look: LookArt = {
  front: ({ name }) => (
    <>
 {range(40).map((i) => {
        const x = Math.round(212 + scatter(i, 12.9) * 172), y = Math.round(24 + scatter(i, 78.2) * 112);
        return <rect key={i} x={x} y={y} width="4" height="7" rx="1" fill={PARTY[i % 6]} opacity=".9" transform={`rotate(${Math.round(scatter(i, 37.7) * 180)} ${x + 2} ${y + 3})`} />;
      })}
 {/* Below the room signs, whose dark backing would hide the name. */}
 <path d="M4 284Q195 304 386 284" fill="none" stroke="#efe6d1" strokeWidth="1.5"/>
 {letters(name).map((ch, i, all) => {
        const t = (i + 1) / (all.length + 1), size = all.length > 13 ? 0.78 : 1;
        return <g key={i} transform={`translate(${Math.round(4 + 382 * t)} ${Math.round(284 + 40 * t * (1 - t))}) scale(${size})`}><path d="M-14 0h28L0 29z" fill={PARTY[i % 6]} /><text y="15" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#14161c">{ch}</text></g>;
      })}
 <Balloon x={222} y={96} c="#ff5fa2" l={90}/><Balloon x={244} y={72} c="#ffc53d" l={112} s={1.05}/><Balloon x={262} y={104} c="#38c6e8" l={80}/>
 {/* These float below the bunting (its flags end at y 323), so no letter is ever covered. */}
 <Balloon x={355} y={362} c="#8f7bff" l={36} s={.85}/><Balloon x={336} y={350} c="#c6ff00" l={48} s={.85}/><Balloon x={26} y={352} c="#ff7a3c" l={46} s={.8}/>
 <g transform="translate(100 576)"><path d="M-30-2h60l-6 4h-48z" fill="#efe6d1"/><path d="M-24-24h48v22h-48z" fill="#ffb8c6"/><path d="M-24-24h48v7q-6 7-12 0-6 7-12 0-6 7-12 0-6 7-12 0z" fill="#fff"/><path d="M-15-42h30v18h-30z" fill="#ffd67a"/><path d="M-15-42h30v5q-5 6-10 0-5 6-10 0-5 6-10 0z" fill="#fff"/>{[-8,0,8].map(x=><g key={x}><path d={`M${x}-42v-11`} stroke="#38c6e8" strokeWidth="2.5"/><path d={`M${x}-61q4 5 0 8q-4-3 0-8`} fill="#ff9d1e"/></g>)}</g>
 <Gift x={222} y={419} w={26} h={24} c="#38c6e8" d="#fff"/><Gift x={252} y={419} w={26} h={18} c="#ff5fa2" d="#ffc53d"/>
 <path d="M286 164l14-26 14 26q-14 6-28 0z" fill="#ff5fa2"/><path d="M291 155l17-5M296 146l8-3" stroke="#ffc53d" strokeWidth="3"/><circle cx="300" cy="137" r="4" fill="#ffc53d"/></>
  ),
};
export default look;
