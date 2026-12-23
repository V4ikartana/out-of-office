import type { ReactNode, Ref } from "react";
import type { RoomKey, skyAt } from "@/domain/flat";

/** Fixed stars: worked out once, the same on the server and the phone. */
const STARS = (() => {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 60 }, (_, i) => (
    <circle key={i} cx={Math.round(next() * 900 - 250)} cy={Math.round(next() * 560 - 380)} r={(next() * 1.1 + 0.4).toFixed(1)} />
  ));
})();

/** The cutaway drawing (D-085). Decorative: the rooms' names and links are real HTML laid over it on Home. */
export function FlatArt({
  lit,
  sky,
  eyes,
  back,
  front,
}: {
  lit: ReadonlySet<RoomKey>;
  sky: ReturnType<typeof skyAt>;
  eyes: Ref<SVGGElement>;
  /** Today's festive look (D-087): behind the building, and over the rooms. */
  back?: ReactNode;
  front?: ReactNode;
}) {
  const on = (r: RoomKey) => (lit.has(r) ? "" : undefined);
  return (
    <>
<defs>
<linearGradient id="flat-wm" x2="0" y2="1"><stop stopColor="#54702a"/><stop offset="1" stopColor="#3d5320"/></linearGradient>
<linearGradient id="flat-wt" x2="0" y2="1"><stop stopColor="#5b2f52"/><stop offset="1" stopColor="#40213f"/></linearGradient>
<linearGradient id="flat-wk" x2="0" y2="1"><stop stopColor="#c9772f"/><stop offset="1" stopColor="#a4561f"/></linearGradient>
<linearGradient id="flat-wh" x2="0" y2="1"><stop stopColor="#2d6a70"/><stop offset="1" stopColor="#1f4d54"/></linearGradient>
<linearGradient id="flat-beamg" x2="0" y2="1"><stop stopColor="#ffe9a8" stopOpacity=".6"/><stop offset="1" stopColor="#ffe9a8" stopOpacity="0"/></linearGradient>
<linearGradient id="flat-couch" x2="0" y2="1"><stop stopColor="#b9e64c"/><stop offset="1" stopColor="#76a024"/></linearGradient>
</defs>
<g className="flat-stars" fill="#fff" opacity={sky.night ? 0.85 : 0}>{STARS}</g>
<circle className="flat-orb" r="19" cx={sky.x} cy={sky.y} fill={sky.day ? "#ffd67a" : "#fdf3d0"} />
<g fill="#0a0d18" opacity=".5"><path d="M-300 640V500h70v-60h60v90h50v-70h80v110h60v-80h90v210zM330 640V470h60v-40h70v70h60v-90h70v120h90v110z"/></g>
<rect x="-400" y="640" width="1200" height="600" fill="#0b0d14"/>
{back}
{/* shell */}
<path d="M8 212h374v432H8z" fill="#d9cfb8"/><path d="M340 212h42v432h-42z" fill="#b9ad93"/><path d="M2 206h386v12H2z" fill="#efe6d1"/>
{/* roof: the Intern */}
<g className="flat-room" data-lit={on("intern")}>
<path d="M212 206V140M372 206V140" stroke="#8b94a3" strokeWidth="3"/><path d="M212 142q80 40 160 0" fill="none" stroke="#8b94a3" strokeWidth="1.5"/>
<g className="flat-bulbs" fill="#ffd67a" opacity={sky.day ? 0.35 : 1}><circle cx="235" cy="154" r="3.5"/><circle cx="262" cy="161" r="3.5"/><circle cx="292" cy="163" r="3.5"/><circle cx="322" cy="161" r="3.5"/><circle cx="349" cy="154" r="3.5"/></g>
<path d="M222 206v-15h26v15z" fill="#a5532e"/><path d="M235 191q-14-8-10-20 10 5 10 20 0-18 12-22 4 14-12 22" fill="#6fae35"/>
<g className="flat-bot"><path d="M300 167v-8" stroke="#dfe3e8" strokeWidth="2.5"/><circle cx="300" cy="157" r="3.6" fill="#c6ff00"/><rect x="278" y="166" width="44" height="27" rx="12" fill="#f1f3f5"/><path d="M278 181q0 12 12 12h20q12 0 12-12v3q0 9-12 9h-20q-12 0-12-9z" fill="#c4cad2"/><rect x="283" y="170" width="34" height="18" rx="9" fill="#0b0c0e"/><g ref={eyes}><g className="flat-lids" fill="#c6ff00"><circle cx="293" cy="179" r="3.3"/><circle cx="307" cy="179" r="3.3"/></g></g><rect x="286" y="194" width="28" height="12" rx="5" fill="#f1f3f5"/></g>
</g>
{/* Cost Centre */}
<g className="flat-room" data-lit={on("money")}>
<rect x="16" y="220" width="175" height="200" fill="url(#flat-wm)"/>
<rect x="28" y="286" width="44" height="54" fill="#e9e2cf"/><path d="M34 298h30M34 308h22M34 318h30M34 328h16" stroke="#8a8f7a" strokeWidth="2.5"/><circle cx="50" cy="286" r="3" fill="#e2483d"/>
<path d="M104 282v14" stroke="#1b2210" strokeWidth="2"/><path d="M88 308l8-14h16l8 14z" fill="#1b2210"/><path d="M88 308h32l30 78H58z" fill="url(#flat-beamg)"/>
<path d="M30 372h148v9H30z" fill="#9b6b3c"/><path d="M30 381h148v4H30z" fill="#6d4826"/><path d="M38 385h8v35h-8zM162 385h8v35h-8z" fill="#6d4826"/>
<rect x="84" y="338" width="50" height="32" rx="3" fill="#10140a" stroke="#c6ff00" strokeWidth="2"/><path d="M92 349h22M92 357h30" stroke="#c6ff00" strokeWidth="2.5"/><path d="M78 370h62v3H78z" fill="#c6ff00"/>
<rect x="142" y="350" width="30" height="22" rx="3" fill="#e4e7ea"/><path d="M142 362h30v10h-30z" fill="#b8bec6"/><path d="M147 350v-16l3 2 3-2 3 2 3-2 3 2 3-2v16z" fill="#f6f2e6"/>
<g fill="#f6f2e6"><path d="M44 366h26v5H44z"/><path d="M46 360h25v5H46z" fill="#ddd6c2"/><path d="M43 354h26v5H43z"/></g>
<rect className="flat-dim" x="16" y="220" width="175" height="200"/></g>
{/* Downtime */}
<g className="flat-room" data-lit={on("downtime")}>
<rect x="199" y="220" width="175" height="200" fill="url(#flat-wt)"/>
<rect x="212" y="290" width="88" height="54" rx="4" fill="#0a0a10"/><g className="flat-tv"><rect x="216" y="294" width="80" height="46" rx="2" fill="#4a7bd6"/><path d="M216 340v-14q20-18 38-4t42-10v28z" fill="#1c2f63"/><circle cx="276" cy="310" r="8" fill="#ffd67a"/></g>
<path d="M206 356h100v8H206z" fill="#80563a"/><path d="M212 364h6v56h-6zM294 364h6v56h-6z" fill="#5b3a26"/>
<path d="M286 372q0-14 14-14h50q14 0 14 14v20h-78z" fill="url(#flat-couch)"/><rect x="278" y="388" width="92" height="22" rx="8" fill="#94c234"/><rect x="274" y="378" width="15" height="34" rx="7" fill="#86b02c"/><path d="M284 412v8M364 412v8" stroke="#24150f" strokeWidth="5"/>
<path d="M316 372h22l-3 18h-16z" fill="#f6f2e6"/><path d="M322 372l1 18M332 372l-1 18" stroke="#e2483d" strokeWidth="3.5"/><g fill="#ffd67a"><circle cx="319" cy="370" r="4"/><circle cx="327" cy="367" r="5"/><circle cx="335" cy="370" r="4"/></g>
<rect className="flat-dim" x="199" y="220" width="175" height="200"/></g>
{/* Kitchen */}
<g className="flat-room" data-lit={on("food")}>
<rect x="16" y="430" width="175" height="206" fill="url(#flat-wk)"/>
<path d="M16 540h175v36H16z" fill="#f3d9a8"/><path d="M16 558h175M51 540v18M86 540v18M121 540v18M156 540v18M33 558v18M68 558v18M103 558v18M138 558v18M173 558v18" stroke="#d9b273" strokeWidth="1.5"/>
<path d="M30 494h70v6H30z" fill="#7a4419"/><path d="M38 478h13v16H38zM56 482h12v12H56zM74 474h16v20H74z" fill="#f6f2e6"/><path d="M38 484h13v5H38zM74 482h16v6H74z" fill="#e2483d"/>
<path d="M16 576h175v10H16z" fill="#f6f2e6"/><path d="M16 586h175v50H16z" fill="#3f5f3a"/><path d="M70 586v50M126 586v50" stroke="#2c4429" strokeWidth="3"/>
<path d="M118 552h46v24h-46z" fill="#2a2f38"/><path d="M118 566h46v10h-46z" fill="#1a1e25"/><path d="M114 550h54v5h-54z" fill="#464e5a"/>
<g className="flat-steam" fill="none" stroke="#fff3d8" strokeWidth="3" strokeLinecap="round"><path d="M132 542q-7-9 0-18"/><path d="M148 542q-7-9 0-18"/></g>
<circle cx="50" cy="568" r="8" fill="#e2483d"/><circle cx="64" cy="569" r="7" fill="#ffb52e"/><path d="M36 574h42l-6 4H42z" fill="#7a4419"/>
<rect className="flat-dim" x="16" y="430" width="175" height="206"/></g>
{/* Household */}
<g className="flat-room" data-lit={on("house")}>
<rect x="199" y="430" width="175" height="206" fill="url(#flat-wh)"/>
<path d="M314 636V514h46v122z" fill="#0b2a2e"/><path d="M314 514l-26 8v114h26z" fill="#c6ff00"/><circle cx="294" cy="582" r="3" fill="#12343a"/><path d="M322 570h18v-9l16 14-16 14v-9h-18z" fill="#c6ff00"/>
<rect x="212" y="494" width="62" height="50" fill="#c79a5e"/><path d="M212 494h62v50h-62z" fill="none" stroke="#7a5630" strokeWidth="3"/><path d="M219 501h18v16h-18z" fill="#f6f2e6"/><path d="M243 503h22v12h-22z" fill="#ffd67a"/><path d="M222 524h24v14h-24z" fill="#ffb8c6"/><path d="M252 522h14v16h-14z" fill="#f6f2e6"/>
<path d="M208 590h68v7h-68z" fill="#e9d3ae"/><path d="M214 597h6v39h-6zM264 597h6v39h-6z" fill="#b3925f"/><path d="M220 584h30l4 6h-36z" fill="#f6f2e6"/><path d="M258 580h10v5h-10zM261 570h4v10h-4z" fill="#a5532e"/><path d="M256 585h14v5h-14z" fill="#7a3417"/>
<rect className="flat-dim" x="199" y="430" width="175" height="206"/></g>

{front}
    </>
  );
}
