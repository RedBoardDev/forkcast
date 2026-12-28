import { StyleSheet, View } from "react-native";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";
import { coverMotif } from "./cover-motif";
import { useTokens } from "./tokens";

const paper = "#FFF9EC";
const leaf = "#296245";
const sage = "#80A848";
const crust = "#D67D34";
const gold = "#F5B541";
const tomato = "#E85930";
const berry = "#AB3829";
const cocoa = "#643528";

const Steam = () => (
  <Path
    d="M75 41c10-11-8-12 2-23M91 34c8-8-6-10 2-19M106 42c8-8-5-10 2-17"
    stroke={paper}
    strokeWidth={4}
    strokeLinecap="round"
    fill="none"
  />
);
const Plate = () => (
  <G>
    <Ellipse cx="91" cy="90" rx="68" ry="40" fill="#235C50" />
    <Ellipse cx="90" cy="85" rx="68" ry="40" fill="#509784" />
    <Ellipse cx="90" cy="85" rx="60" ry="34" fill={paper} />
  </G>
);
const Sprig = ({ x, y, angle = 0 }: { x: number; y: number; angle?: number }) => (
  <G transform={`translate(${x} ${y}) rotate(${angle})`}>
    <Path d="M0 0Q-16 0-19-13Q-4-17 0 0" fill={sage} />
    <Path d="M-1 0Q0-17 16-18Q16-1-1 0" fill={leaf} />
    <Path d="M-2 2 9-11" stroke={sage} strokeWidth={1.6} strokeLinecap="round" />
  </G>
);

const pot = (color: string, shade: string) => (
  <G>
    <Steam />
    <Path d="M40 77H26q-5 0-5 6t6 6h18m95-12h14q5 0 5 6t-6 6h-18" fill={cocoa} />
    <Path d="M36 67h108l-5 38q-3 23-49 23t-49-23Z" fill={shade} />
    <Path d="M36 66h98l-5 37q-3 18-42 18-41 0-46-16Z" fill={color} />
    <Path
      d="M49 85q1 18 7 20"
      fill="none"
      stroke={paper}
      strokeWidth={5}
      opacity={0.75}
      strokeLinecap="round"
    />
    <Ellipse cx="90" cy="69" rx="56" ry="10" fill={cocoa} />
    <G rotation={-9} origin="90,59">
      <Path d="M34 64Q41 44 90 44t56 20Z" fill={color} />
      <Rect x="31" y="61" width="118" height="9" rx="4.5" fill={shade} />
      <Rect x="76" y="37" width="28" height="11" rx="5.5" fill={cocoa} />
      <Path
        d="M49 56q8-5 18-6"
        fill="none"
        stroke={paper}
        strokeWidth={4}
        opacity={0.8}
        strokeLinecap="round"
      />
    </G>
  </G>
);

const bowl = (
  <G>
    <Steam />
    <Path d="M67 113h46v10q-24 12-46 0Z" fill={leaf} />
    <Path d="M29 70h122q-8 52-61 52T29 70" fill="#307565" />
    <Path d="M29 70h108q-10 46-55 46T29 70" fill="#62A88F" />
    <Ellipse cx="90" cy="68" rx="61" ry="24" fill={paper} />
    <Ellipse cx="90" cy="69" rx="54" ry="18" fill={gold} />
    <Path
      d="M48 75q16-14 40-12t26 9q0 7-25 6t-8-8M63 81Q49 68 78 67m31-7q31 4 22 15"
      fill="none"
      stroke="#FFF0B7"
      strokeWidth="4"
      strokeLinecap="round"
    />
    <Path d="M108 74l39-51q4-6 10-1t-2 10l-41 41Z" fill={cocoa} />
    <Sprig x={89} y={65} angle={-15} />
    <Path d="m51 68 5 1m36 4 3-2m24 7 4-2" stroke={leaf} strokeWidth={3} strokeLinecap="round" />
    <Path
      d="M45 89q6 10 14 13"
      stroke={paper}
      strokeWidth={5}
      strokeLinecap="round"
      fill="none"
      opacity={0.7}
    />
  </G>
);
const tart = (
  <G rotation={-10} origin="90,80">
    <Plate />
    <Ellipse cx="89" cy="77" rx="56" ry="36" fill="#AA5427" />
    <Ellipse cx="89" cy="71" rx="56" ry="35" fill="#F0A043" />
    <Ellipse cx="89" cy="71" rx="49" ry="29" fill="#FFE19A" />
    <Path d="M89 70 134 50l10 28Z" fill={paper} />
    <Path d="M89 70 134 50l3 5-40 16Z" fill={crust} />
    <G fill={tomato}>
      <Ellipse cx="75" cy="55" rx="14" ry="9" />
      <Ellipse cx="79" cy="85" rx="14" ry="9" />
      <Ellipse cx="56" cy="71" rx="12" ry="8" />
      <Ellipse cx="105" cy="54" rx="11" ry="8" />
      <Ellipse cx="114" cy="86" rx="12" ry="8" />
    </G>
    <Path
      d="m68 54 4-2m4 35 6-4m-30-10 3-3m50-12 3-4m3 32 4-2"
      stroke="#FFBE78"
      strokeWidth={3}
      strokeLinecap="round"
    />
    <Sprig x={85} y={73} angle={-24} />
    <Sprig x={81} y={69} angle={135} />
    <G transform="translate(18 -10)">
      <Path d="M89 70 134 50q11 6 10 28Z" fill={crust} />
      <Path d="M89 66 134 46q10 6 10 28Z" fill="#FFD47E" />
      <Ellipse cx="126" cy="62" rx="10" ry="7" fill={tomato} />
    </G>
  </G>
);
const fruitTart = (
  <G rotation={-9} origin="90,84">
    <Plate />
    <Ellipse cx="90" cy="79" rx="56" ry="34" fill="#984527" />
    <Ellipse cx="90" cy="70" rx="56" ry="34" fill={crust} />
    <Ellipse cx="90" cy="68" rx="54" ry="32" fill="#FFCF6F" />
    <G transform="translate(90 68) scale(1 0.6)">
      <Circle r="47" fill="#C55F32" />
      {Array.from({ length: 14 }, (_, i) => (i * 360) / 14).map((angle) => (
        <G key={angle} rotation={angle}>
          <Path d="M-10 -43Q17 -42 10 -7Q7 -26 -10 -43" fill={berry} />
          <Path d="M-13 -44Q13 -44 9 -9Q-14 -19 -13 -44" fill="#FFF2AF" />
          <Path d="M-10 -35Q6 -29 9 -9Q-10 -19 -10 -35" fill="#F8AF43" />
        </G>
      ))}
      <Circle r="11" fill={gold} />
      <Circle cx="-2" cy="-2" r="7" fill="#FFF2AF" />
    </G>
    <G transform="translate(117 30)">
      <Path d="M0 5Q-16 -5 -21 12T-7 40Q0 37 7 40Q26 26 21 12T0 5" fill={berry} />
      <Path d="M0 5Q-16 -5 -21 12T-7 40Q7 36 11 19T0 5" fill={tomato} />
      <Path d="M0 8Q0 -1 5 -11" stroke={cocoa} strokeWidth="4" strokeLinecap="round" fill="none" />
      <Path d="M0 3Q-19 3 -20 -10Q-3 -13 0 3" fill={leaf} />
      <Path
        d="M-14 16Q-14 11 -10 10"
        stroke={paper}
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
    </G>
  </G>
);
const pancakes = (
  <G>
    <Plate />
    {[85, 72, 59].map((y) => (
      <G key={y} transform={`translate(90 ${y})`}>
        <Ellipse cy="7" rx="50" ry="24" fill="#AB532B" />
        <Ellipse cy="4" rx="51" ry="24" fill="#FFD47E" />
        <Ellipse rx="49" ry="24" fill={crust} />
        <Ellipse rx="44" ry="21" fill={gold} />
      </G>
    ))}
    <Path
      d="M66 50Q89 40 112 49T130 67Q127 71 126 86T116 87Q116 70 106 75Q102 76 101 93T88 92Q92 73 70 70T66 50"
      fill="#B7541E"
    />
    <Path
      d="M97 81v9m26-18v5M64 59q-1-3 6-5"
      stroke="#F09A3B"
      strokeWidth="3"
      fill="none"
      strokeLinecap="round"
    />
    <Path d="M76 46 95 39 110 46v9l-21 7-13-7Z" fill="#FFD470" />
    <Path d="M76 46 95 39 110 46 90 53Z" fill={paper} />
    <Circle cx="51" cy="92" r="9" fill={berry} />
    <Circle cx="65" cy="99" r="8" fill="#343F67" />
    <Circle cx="72" cy="88" r="7" fill="#596593" />
    <Circle cx="48" cy="89" r="2" fill="#FFAF80" />
    <Circle cx="63" cy="96" r="2" fill="#9BA0BB" />
  </G>
);
const slice = (
  <G>
    <Plate />
    <Path d="M42 67 119 43q18 5 18 24v33l-95 5Z" fill={crust} />
    <Path d="M42 60q27 8 95-1v36l-95 5Z" fill="#FFD480" />
    <Path d="M42 78l95-6v8l-95 6Z" fill="#C55038" />
    <Path d="M42 62 119 33q23 3 21 29l-4 3q0 16-9 10l-3-9-42 3q-3 17-11 0l-29 2Z" fill={paper} />
    <Path d="M105 41q5-19 18-24" stroke={leaf} strokeWidth="3" strokeLinecap="round" fill="none" />
    <Circle cx="104" cy="41" r="13" fill={berry} />
    <Circle cx="101" cy="39" r="11" fill={tomato} />
    <Circle cx="97" cy="36" r="3" fill="#FFC88E" />
    <Path d="M52 93h4m49-4h5m5-18h4" stroke={crust} strokeWidth={3} strokeLinecap="round" />
  </G>
);
const pear = (
  <G>
    <G rotation={18} origin="88,85">
      <Path
        d="M70 52c-1-23 32-26 35-3 2 16 24 26 24 46 0 44-86 48-86 1 0-20 23-24 27-44"
        fill="#CF8A27"
      />
      <Path
        d="M70 52c-1-23 27-23 29-3 1 16 18 27 18 46 0 37-74 41-74 1 0-20 23-24 27-44"
        fill="#F6C646"
      />
      <Path d="M84 37q-3-9 3-21" stroke={cocoa} strokeWidth={5} strokeLinecap="round" fill="none" />
      <Path d="M84 34q-3-22-37-15 13 22 37 15Z" fill={leaf} />
      <Path d="M54 98q-1-9 8-17" stroke={paper} strokeWidth="6" strokeLinecap="round" fill="none" />
      <Path d="M91 103h1m8-11h1m-15-9h1" stroke={crust} strokeWidth={4} strokeLinecap="round" />
    </G>
    <G rotation={-24} origin="126,98">
      <Path d="M126 61q24 24 24 43a25 25 0 0 1-50 0q1-19 26-43" fill={sage} />
      <Path d="M125 65q21 23 21 37a21 21 0 1 1-42 0q1-15 21-37" fill={paper} />
      <Ellipse cx="121" cy="102" rx="3" ry="5" fill={cocoa} />
      <Ellipse cx="130" cy="102" rx="3" ry="5" fill={cocoa} />
    </G>
  </G>
);
const lemon = (
  <G>
    <Path
      d="M42 91Q36 58 76 48q13-2 20-9t18 4q27 34-10 60-13 9-36 10-9 0-17 5T37 105Z"
      fill={gold}
    />
    <Path d="M42 91Q36 58 76 48q13-2 20-9t18 4q18 27-13 51-18 12-60 12Z" fill="#FFDA4A" />
    <Path d="M100 43Q71 45 63 17q31 1 37 26" fill={leaf} />
    <Path d="M103 40q20-25 42-9-16 16-42 9" fill={sage} />
    <Path d="M54 80q2-9 14-14" stroke={paper} strokeWidth={6} strokeLinecap="round" fill="none" />
    <Circle cx="119" cy="93" r="35" fill={crust} />
    <Circle cx="119" cy="91" r="33" fill={paper} />
    <Circle cx="119" cy="91" r="28" fill={gold} />
    <Path d="m119 61v60M89 91h60m-52-22 44 44m0-44-44 44" stroke={paper} strokeWidth={3} />
  </G>
);
const loaf = (
  <G rotation={-18} origin="90,82">
    <Path d="M22 84c0-57 120-74 136 0 7 54-143 54-136 0" fill="#A64A21" />
    <Path d="M22 84c0-57 120-74 136 0-2 39-132 39-136 0" fill={crust} />
    <Path d="M22 83C25 28 140 17 155 79 125 62 88 122 22 83" fill="#EFA048" />
    <Path
      d="M43 69q3-16 21-23-8 16-2 35Q50 81 43 69M77 62q0-18 18-23-5 14 3 34Q82 71 77 62M108 58q0-11 13-13 0 9 10 22-18 3-23-9"
      fill="#FFDB94"
    />
    <Path
      d="M51 67q-1-8 8-18m27 11q-2-9 6-18m24 15 3-9"
      stroke="#BB632E"
      strokeWidth={4}
      fill="none"
      strokeLinecap="round"
    />
    <Path
      d="m34 83 4 2m25 14h4m6-10 3-2m35 9 3-3m18-15 4 1"
      stroke="#FFE8B4"
      strokeWidth="3"
      strokeLinecap="round"
    />
  </G>
);
const greens = (
  <G>
    <Ellipse cx="90" cy="74" rx="64" ry="28" fill={leaf} />
    <Path
      d="M52 87Q17 62 37 50q9-4 18 2-2-25 24-19 12 4 8 31 16-18 28-14 20-15 26 12t-17 32"
      fill={sage}
    />
    <Sprig x={92} y={68} angle={23} />
    <Sprig x={56} y={85} angle={-20} />
    <Circle cx="69" cy="70" r="13" fill={tomato} />
    <Circle cx="122" cy="72" r="13" fill={tomato} />
    <Path d="m88 72 16-13 15 18-19 12Z" fill={paper} />
    <Path
      d="M58 48q17 0 22 15M97 52q7-20 21-18"
      stroke={leaf}
      strokeWidth={5}
      fill="none"
      strokeLinecap="round"
    />
    <Path d="M26 73q64 23 128 0-10 55-64 55T26 73" fill="#B63D26" />
    <Path d="M26 73q60 20 115 4-14 41-54 42T26 73" fill={tomato} />
    <Path d="M45 91q4 8 13 13" stroke={paper} strokeWidth="5" strokeLinecap="round" fill="none" />
  </G>
);

const pots = [
  pot(leaf, "#134832"),
  pot(tomato, berry),
  pot(gold, crust),
  pot("#468E81", "#236359"),
  pot(berry, "#873023"),
];
export const CoverArt = ({
  seed,
  title = "",
  motif = coverMotif(title),
}: {
  seed: number;
  title?: string;
  motif?: ReturnType<typeof coverMotif>;
}) => {
  const t = useTokens();
  const stylesByMotif = {
    pot: [
      pots[seed % pots.length],
      [t.mustardTint, t.coralTint, t.mintTint, t.oliveTint, t.estimatedTint][seed % pots.length] ??
        t.oliveTint,
    ],
    tart: [tart, t.coralTint],
    fruitTart: [fruitTart, t.coralTint],
    pancakes: [pancakes, t.mintTint],
    pear: [pear, t.oliveTint],
    slice: [slice, t.mustardTint],
    lemon: [lemon, t.mintTint],
    loaf: [loaf, t.estimatedTint],
    bowl: [bowl, t.oliveTint],
    greens: [greens, t.mintTint],
  } as const;
  const [art, backgroundColor] = stylesByMotif[motif];
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor }]}
      accessible={false}
      pointerEvents="none"
    >
      <Svg width="100%" height="100%" viewBox="0 0 180 148">
        <Ellipse cx="92" cy="124" rx="60" ry="8" fill="#683D18" opacity={0.12} />
        {art}
      </Svg>
    </View>
  );
};

export function CookbookArt() {
  const t = useTokens();
  return (
    <View style={book.art} accessible={false} pointerEvents="none">
      <View style={[book.pages, { backgroundColor: t.olive, borderColor: t.oliveText }]} />
      <View style={[book.cover, { borderColor: t.card, backgroundColor: t.oliveTint }]}>
        <CoverArt seed={1} motif="greens" />
        <View style={[book.spine, { backgroundColor: t.olive }]} />
        <View style={[book.ribbon, { backgroundColor: t.coral }]} />
      </View>
    </View>
  );
}

const book = StyleSheet.create({
  art: { width: 126, height: 128, alignSelf: "center", marginVertical: 8 },
  pages: {
    width: 100,
    height: 115,
    position: "absolute",
    top: 6,
    left: 18,
    borderRadius: 13,
    borderWidth: 1,
    transform: [{ rotate: "9deg" }],
  },
  cover: {
    width: 104,
    height: 120,
    borderRadius: 14,
    borderWidth: 3,
    marginLeft: 6,
    overflow: "hidden",
    transform: [{ rotate: "-7deg" }],
    boxShadow: "0 5px 10px rgba(30, 40, 4, 0.13)",
  },
  spine: { position: "absolute", left: 0, top: 0, bottom: 0, width: 8 },
  ribbon: {
    position: "absolute",
    right: 12,
    top: 0,
    height: 23,
    width: 10,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
});
