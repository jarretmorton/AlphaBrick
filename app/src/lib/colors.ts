/**
 * Fallback LDraw color table, used when a packed model carries no !COLOUR
 * preamble. Values follow LDConfig.ldr (LDraw, CC BY 4.0); BrickLink color
 * IDs are a built-in fallback that data/part-map.json overrides when present.
 * Every other LDConfig color (rubber, metal contacts, canvas...) comes from
 * data/ldraw-colors.json: parts use those codes inside their own files.
 */
import list from '../../../data/ldraw-colors.json' with { type: 'json' };

export interface Color {
  code: number;
  name: string;
  /** #RRGGBB */
  value: string;
  edge: string;
  alpha?: number;
  /** BrickLink color ID, if known. */
  bricklink?: number;
}

// code, name, value, BrickLink id (edge derived), alpha for transparent
const T = 128;
const TABLE: [number, string, string, number | undefined, number?][] = [
  [0, 'Black', '#1B2A34', 11],
  [1, 'Blue', '#1E5AA8', 7],
  [2, 'Green', '#00852B', 6],
  [3, 'Dark Turquoise', '#069D9F', 39],
  [4, 'Red', '#B40000', 5],
  [5, 'Dark Pink', '#D3359D', 47],
  [6, 'Brown', '#543324', 8],
  [7, 'Light Grey', '#8A928D', 9],
  [8, 'Dark Grey', '#545955', 10],
  [9, 'Light Blue', '#97CBD9', 62],
  [10, 'Bright Green', '#58AB41', 36],
  [11, 'Light Turquoise', '#00AAA4', 40],
  [12, 'Salmon', '#F06D61', 25],
  [13, 'Pink', '#F6A9BB', 56],
  [14, 'Yellow', '#FAC80A', 3],
  [15, 'White', '#F4F4F4', 1],
  [17, 'Light Green', '#ADD9A8', 38],
  [18, 'Light Yellow', '#FFD67F', 33],
  [19, 'Tan', '#D7BA8C', 2],
  [20, 'Light Violet', '#AFBED6', 44],
  [22, 'Purple', '#671F81', 24],
  [23, 'Dark Blue Violet', '#0E3E9A', 109],
  [25, 'Orange', '#D67923', 4],
  [26, 'Magenta', '#901F76', 71],
  [27, 'Lime', '#A5CA18', 34],
  [28, 'Dark Tan', '#897D62', 69],
  [29, 'Bright Pink', '#FF9ECD', 104],
  [30, 'Medium Lavender', '#A06EB9', 157],
  [31, 'Lavender', '#CDA4DE', 154],
  [33, 'Trans Dark Blue', '#0020A0', 14, T],
  [34, 'Trans Green', '#237841', 20, T],
  [36, 'Trans Red', '#C91A09', 17, T],
  [40, 'Trans Black', '#635F52', 13, T],
  [41, 'Trans Medium Blue', '#559AB7', 74, T],
  [42, 'Trans Neon Green', '#C0FF00', 16, T],
  [43, 'Trans Light Blue', '#AEE9EF', 15, T],
  [46, 'Trans Yellow', '#F5CD2F', 19, T],
  [47, 'Trans Clear', '#FCFCFC', 12, T],
  [70, 'Reddish Brown', '#5F3109', 88],
  [71, 'Light Bluish Grey', '#969696', 86],
  [72, 'Dark Bluish Grey', '#646464', 85],
  [73, 'Medium Blue', '#7396C8', 42],
  [74, 'Medium Green', '#7FC475', 37],
  [78, 'Light Nougat', '#FFC995', 90],
  [84, 'Medium Nougat', '#AA7D55', 150],
  [85, 'Dark Purple', '#441A91', 89],
  [92, 'Nougat', '#BB805A', 28],
  [135, 'Pearl Light Grey', '#A0A0A0', 66],
  [148, 'Pearl Dark Grey', '#575857', 77],
  [179, 'Flat Silver', '#898788', 95],
  [191, 'Bright Light Orange', '#FCAC00', 110],
  [212, 'Bright Light Blue', '#9DC3F7', 105],
  [226, 'Bright Light Yellow', '#FFEC6C', 103],
  [272, 'Dark Blue', '#19325A', 63],
  [288, 'Dark Green', '#00451A', 80],
  [297, 'Pearl Gold', '#AA7F2E', 115],
  [308, 'Dark Brown', '#352100', 120],
  [320, 'Dark Red', '#720012', 59],
  [321, 'Dark Azure', '#469BC3', 153],
  [322, 'Medium Azure', '#68C3E2', 156],
  [323, 'Light Aqua', '#D3F2EA', 152],
  [326, 'Yellowish Green', '#E2F99A', 158],
  [330, 'Olive Green', '#77774E', 155],
  [335, 'Sand Red', '#88605E', 58],
  [351, 'Medium Dark Pink', '#F785B1', 94],
  [353, 'Coral', '#FF6D77', 220],
  [373, 'Sand Purple', '#75657D', 54],
  [378, 'Sand Green', '#708E7C', 48],
  [379, 'Sand Blue', '#70819A', 55],
  [383, 'Chrome Silver', '#CECECE', 22],
  [462, 'Medium Orange', '#F58624', 31],
  [484, 'Dark Orange', '#91501C', 68],
  [503, 'Very Light Grey', '#BCB4A5', 49],
];

const BLACK = '#1B2A34';
const edgeOf = (value: string) => (value === BLACK ? '#808080' : '#333333');

export const FALLBACK_COLORS: Map<number, Color> = new Map(
  TABLE.map(([code, name, value, bricklink, alpha]) => [
    code,
    { code, name, value, edge: edgeOf(value), bricklink, ...(alpha ? { alpha } : {}) },
  ]),
);
for (const [code, name, value, , alpha] of list.colors as [number, string, string, string, number?][]) {
  if (!FALLBACK_COLORS.has(code)) FALLBACK_COLORS.set(code, { code, name, value, edge: edgeOf(value), ...(alpha ? { alpha } : {}) });
}

export const MAIN_COLOR = 16;
export const EDGE_COLOR = 24;

/** Color lookup: the model's own !COLOUR defs first, then the fallback table. */
export class ColorTable {
  private own: Map<number, Color>;
  constructor(own: Map<number, { code: number; name: string; value: string; edge: string; alpha?: number }> = new Map()) {
    this.own = new Map([...own].map(([k, c]) => [k, { ...c, name: c.name.replace(/_/g, ' ') }]));
  }
  get(code: number): Color {
    const own = this.own.get(code);
    const fb = FALLBACK_COLORS.get(code);
    if (own) return { ...own, bricklink: fb?.bricklink };
    if (fb) return fb;
    if (code >= 0x2000000) {
      const hex = '#' + (code & 0xffffff).toString(16).padStart(6, '0').toUpperCase();
      return { code, name: `Direct ${hex}`, value: hex, edge: '#333333' };
    }
    return { code, name: `Unknown color ${code}`, value: '#FF00FF', edge: '#333333' };
  }
  /** Define a color the model does not (one picked in the Color tool); its own definitions win. */
  add(c: { code: number; name: string; value: string; edge?: string; alpha?: number }) {
    if (this.own.has(c.code) || FALLBACK_COLORS.has(c.code)) return;
    this.own.set(c.code, { code: c.code, name: c.name, value: c.value, edge: c.edge ?? '#333333', ...(c.alpha ? { alpha: c.alpha } : {}) });
  }
  isKnown(code: number): boolean {
    return this.own.has(code) || FALLBACK_COLORS.has(code) || code >= 0x2000000;
  }
}
