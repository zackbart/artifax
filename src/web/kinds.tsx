import type { ReactNode } from "react";
import type { MainFile } from "../artifacts/main-file.ts";

const SHEET = "var(--paper)";
const EDGE = "var(--rule)";
const LINE = "var(--field)";
const STRONG = "var(--muted)";

interface BarsProps {
  readonly x: number;
  readonly y: number;
  readonly widths: ReadonlyArray<number>;
}

const Bars = ({ x, y, widths }: BarsProps) =>
  widths.map((width, index) => (
    <rect key={`${index}-${width}`} x={x} y={y + index * 8} width={width} height="3" rx="1.5" fill={LINE} />
  ));

interface KindCard {
  readonly label: string;
  readonly drawing: ReactNode;
}

export const KIND_CARDS: Record<MainFile, KindCard> = {
  "index.html": {
    label: "Page",
    drawing: (
      <>
        <rect x="26" y="20" width="108" height="90" rx="6" fill={SHEET} stroke={EDGE} />
        <circle cx="34" cy="28" r="1.75" fill={LINE} />
        <circle cx="40" cy="28" r="1.75" fill={LINE} />
        <circle cx="46" cy="28" r="1.75" fill={LINE} />
        <rect x="34" y="37" width="92" height="28" rx="3" fill={LINE} />
        <Bars x={34} y={73} widths={[70, 84, 52, 78]} />
      </>
    ),
  },
  "doc.md": {
    label: "Doc",
    drawing: (
      <>
        <rect x="44" y="18" width="72" height="92" rx="5" fill={SHEET} stroke={EDGE} />
        <rect x="54" y="30" width="34" height="5" rx="2.5" fill={STRONG} />
        <Bars x={54} y={43} widths={[52, 48, 51, 30, 50, 46, 52]} />
      </>
    ),
  },
  "deck.json": {
    label: "Slides",
    drawing: (
      <>
        <rect x="42" y="18" width="76" height="50" rx="4" fill={SHEET} stroke={EDGE} />
        <rect x="35" y="23" width="90" height="52" rx="4" fill={SHEET} stroke={EDGE} />
        <rect x="28" y="28" width="104" height="58" rx="5" fill={SHEET} stroke={EDGE} />
        <rect x="40" y="48" width="56" height="6" rx="3" fill={STRONG} />
        <Bars x={40} y={61} widths={[38]} />
      </>
    ),
  },
  "brand.json": {
    label: "Brand kit",
    drawing: (
      <>
        <rect x="32" y="22" width="46" height="56" rx="6" fill={SHEET} stroke={EDGE} />
        <text x="55" y="58" textAnchor="middle" fontSize="22" fontWeight="600" fill={STRONG}>
          Aa
        </text>
        <rect x="84" y="22" width="20" height="25" rx="5" fill={STRONG} />
        <rect x="108" y="22" width="20" height="25" rx="5" fill={LINE} />
        <rect x="84" y="53" width="20" height="25" rx="5" fill={LINE} opacity="0.6" />
        <rect x="108" y="53" width="20" height="25" rx="5" fill={SHEET} stroke={EDGE} />
      </>
    ),
  },
  "research.json": {
    label: "Research",
    drawing: (
      <>
        <rect x="26" y="20" width="108" height="90" rx="6" fill={SHEET} stroke={EDGE} />
        <rect x="26" y="37" width="108" height="1" fill={EDGE} />
        <Bars x={36} y={28} widths={[20]} />
        <Bars x={68} y={28} widths={[26]} />
        <Bars x={106} y={28} widths={[16]} />
        <Bars x={36} y={46} widths={[22, 16, 24, 18, 21, 14, 23]} />
        <Bars x={68} y={46} widths={[30, 26, 20, 28, 24, 30, 22]} />
        {[12, 18, 8, 15, 10, 17, 6].map((width, index) => (
          <rect key={width} x="106" y={46 + index * 8} width={width} height="3" rx="1.5" fill={STRONG} />
        ))}
      </>
    ),
  },
  "board.json": {
    label: "Design board",
    drawing: (
      <>
        <rect x="20" y="24" width="50" height="40" rx="4" fill={SHEET} stroke={EDGE} />
        <rect x="26" y="30" width="38" height="13" rx="2" fill={LINE} />
        <Bars x={26} y={49} widths={[30, 22]} />
        <rect x="78" y="24" width="38" height="52" rx="4" fill={SHEET} stroke={EDGE} />
        <rect x="84" y="30" width="26" height="20" rx="2" fill={LINE} />
        <Bars x={84} y={56} widths={[24, 18]} />
        <rect x="124" y="24" width="18" height="34" rx="4" fill={SHEET} stroke={EDGE} />
        <rect x="128" y="29" width="10" height="11" rx="2" fill={LINE} />
      </>
    ),
  },
};
