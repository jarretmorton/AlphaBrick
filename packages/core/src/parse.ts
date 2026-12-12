import { matFromLDraw, type Mat } from './math.ts';

export type Winding = 'CCW' | 'CW';

export interface RefLine {
  kind: 1;
  line: number; // 1-based line number in the source text
  color: number;
  matrix: Mat;
  file: string; // normalised name (lower case, forward slashes)
  rawFile: string;
  step: number; // 0-based step index within the containing file
  invert: boolean; // preceded by 0 BFC INVERTNEXT
  winding: Winding | null; // local winding in effect (null if file not certified)
}

export interface PrimLine {
  kind: 2 | 3 | 4 | 5;
  line: number;
  color: number;
  coords: number[];
  winding: Winding | null;
}

export interface MetaLine {
  kind: 0;
  line: number;
  text: string; // text after the leading "0"
}

export type Line = RefLine | PrimLine | MetaLine;

export interface ParseIssue {
  file: string;
  line: number;
  message: string;
}

export interface LDrawFile {
  name: string; // normalised name
  rawName: string;
  description: string;
  author?: string;
  /** First token of !LDRAW_ORG, e.g. Part, Subpart, Primitive, Unofficial_Part, Model. */
  orgType?: string;
  category?: string;
  keywords: string[];
  /** true: BFC CERTIFY; false: NOCERTIFY or no BFC statement. */
  certified: boolean;
  lines: Line[];
  refs: RefLine[];
  stepCount: number;
  /** Raw source text of this file (for packing). */
  source: string;
}

export interface ColourDef {
  code: number;
  name: string;
  value: string;
  edge: string;
  alpha?: number;
  material?: string;
}

export interface LDrawDocument {
  files: Map<string, LDrawFile>;
  /** Order of 0 FILE entries; first is the main model. */
  order: string[];
  main: string;
  colours: Map<number, ColourDef>;
  issues: ParseIssue[];
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\\/g, '/').toLowerCase();
}

/**
 * Library identity of a file name: packed files store parts as parts/x.dat and
 * primitives as p/x.dat, while models reference x.dat. Strip those prefixes.
 */
export function canonicalName(name: string): string {
  return normalizeName(name).replace(/^(parts|p)\//, '');
}

export function parseColourCode(tok: string): number {
  if (/^0x/i.test(tok)) return parseInt(tok.slice(2), 16);
  if (/^#/.test(tok)) return parseInt(tok.slice(1), 16) | 0x2000000;
  return Number(tok);
}

const COLOUR_RE = /^!COLOUR\s+(\S+)\s+CODE\s+(\d+)\s+VALUE\s+(#[0-9A-Fa-f]{6})\s+EDGE\s+(\S+)(.*)$/;

export function parseColourMeta(text: string): ColourDef | null {
  const m = COLOUR_RE.exec(text.trim());
  if (!m) return null;
  const def: ColourDef = { code: Number(m[2]), name: m[1], value: m[3], edge: m[4] };
  const alpha = /ALPHA\s+(\d+)/.exec(m[5]);
  if (alpha) def.alpha = Number(alpha[1]);
  const mat = /\b(CHROME|PEARLESCENT|RUBBER|MATTE_METALLIC|METAL|MATERIAL)\b/.exec(m[5]);
  if (mat) def.material = mat[1];
  return def;
}

interface Builder {
  file: LDrawFile;
  invertNext: boolean;
  winding: Winding | null;
  bodyStarted: boolean;
  headerLines: number;
}

function newBuilder(rawName: string): Builder {
  return {
    file: {
      name: normalizeName(rawName),
      rawName,
      description: '',
      keywords: [],
      certified: false,
      lines: [],
      refs: [],
      stepCount: 1,
      source: '',
    },
    invertNext: false,
    winding: null,
    bodyStarted: false,
    headerLines: 0,
  };
}

/**
 * Parse LDraw text: a single .ldr/.dat or a multi-part .mpd (0 FILE / 0 NOFILE).
 * Never throws on bad content; problems are returned in `issues`.
 */
export function parseLDraw(text: string, defaultName = 'main.ldr'): LDrawDocument {
  const rawLines = text.replace(/^﻿/, '').split(/\r?\n/);
  const doc: LDrawDocument = { files: new Map(), order: [], main: '', colours: new Map(), issues: [] };
  const hasFileMeta = rawLines.some((l) => /^\s*0\s+FILE\s+/.test(l));

  // Content before the first 0 FILE is the main model when it has geometry
  // (three.js packed files), and is dropped otherwise (e.g. an LDConfig header).
  let cur: Builder | null = newBuilder(defaultName);
  let preamble = hasFileMeta;
  let curSource: string[] = [];
  const finish = () => {
    if (!cur) return;
    if (preamble) {
      preamble = false;
      if (!cur.file.lines.some((l) => l.kind !== 0)) {
        cur = null;
        curSource = [];
        return;
      }
    }
    // steps after the last part (e.g. a closing 0 STEP) are empty: drop them
    const f = cur.file;
    f.stepCount = f.refs.reduce((m, r) => Math.max(m, r.step + 1), 1);
    while (curSource.length && curSource[curSource.length - 1].trim() === '') curSource.pop();
    f.source = curSource.join('\n') + '\n';
    if (doc.files.has(f.name)) {
      doc.issues.push({ file: f.name, line: 0, message: `duplicate 0 FILE ${f.rawName}` });
    } else {
      doc.files.set(f.name, f);
      doc.order.push(f.name);
    }
    cur = null;
    curSource = [];
  };

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const lineNo = i + 1;
    const t = raw.trim();
    const fileMatch = /^0\s+FILE\s+(.+)$/.exec(t);
    if (fileMatch) {
      finish();
      cur = newBuilder(fileMatch[1].trim());
      curSource = [raw];
      continue;
    }
    if (/^0\s+NOFILE\b/.test(t)) {
      finish();
      continue;
    }
    if (t === '') {
      if (cur) curSource.push(raw);
      continue;
    }
    const toks = t.split(/\s+/);
    const type = toks[0];
    if (type === '0') {
      const meta = t.slice(1).trim();
      if (meta.startsWith('!COLOUR')) {
        const c = parseColourMeta(meta);
        if (c) doc.colours.set(c.code, c);
      }
      if (!cur) continue; // between 0 NOFILE and the next 0 FILE
      curSource.push(raw);
      handleMeta(cur, meta, lineNo);
      continue;
    }
    if (!cur) {
      doc.issues.push({ file: '', line: lineNo, message: 'geometry after 0 NOFILE outside any 0 FILE' });
      continue;
    }
    curSource.push(raw);
    cur.bodyStarted = true;
    const f = cur.file;
    if (type === '1') {
      if (toks.length < 15) {
        doc.issues.push({ file: f.name, line: lineNo, message: 'type 1 line needs 15 fields' });
        continue;
      }
      const nums = toks.slice(2, 14).map(Number);
      const color = parseColourCode(toks[1]);
      if (nums.some((n) => !Number.isFinite(n)) || !Number.isFinite(color)) {
        doc.issues.push({ file: f.name, line: lineNo, message: 'type 1 line has non-numeric fields' });
        continue;
      }
      // file name may contain spaces: take everything after the 14th token
      const rawFile = t.replace(/^(\S+\s+){14}/, '');
      const ref: RefLine = {
        kind: 1,
        line: lineNo,
        color,
        matrix: matFromLDraw(nums),
        file: normalizeName(rawFile),
        rawFile,
        step: f.stepCount - 1,
        invert: cur.invertNext,
        winding: cur.winding,
      };
      cur.invertNext = false;
      f.lines.push(ref);
      f.refs.push(ref);
    } else if (type === '2' || type === '3' || type === '4' || type === '5') {
      const kind = Number(type) as 2 | 3 | 4 | 5;
      const need = { 2: 8, 3: 11, 4: 14, 5: 14 }[kind];
      const nums = toks.slice(2, need).map(Number);
      const color = parseColourCode(toks[1]);
      if (toks.length < need || nums.some((n) => !Number.isFinite(n))) {
        doc.issues.push({ file: f.name, line: lineNo, message: `type ${type} line malformed` });
        continue;
      }
      f.lines.push({ kind, line: lineNo, color, coords: nums, winding: cur.winding });
      cur.invertNext = false;
    } else {
      doc.issues.push({ file: f.name, line: lineNo, message: `unknown line type ${type}` });
    }
  }
  finish();
  doc.main = doc.order[0] ?? '';
  return doc;
}

function handleMeta(b: Builder, meta: string, lineNo: number) {
  const f = b.file;
  f.lines.push({ kind: 0, line: lineNo, text: meta });
  if (!b.bodyStarted && f.description === '' && b.headerLines === 0) {
    b.headerLines++;
    if (!/^(Name:|Author:|!|BFC|STEP|\/\/)/.test(meta)) {
      f.description = meta;
      return;
    }
  }
  b.headerLines++;
  let m: RegExpExecArray | null;
  if ((m = /^Author:\s*(.*)$/.exec(meta))) f.author = m[1].trim();
  else if ((m = /^!LDRAW_ORG\s+(\S+)/.exec(meta))) f.orgType = m[1];
  else if ((m = /^!CATEGORY\s+(.+)$/.exec(meta))) f.category = m[1].trim();
  else if ((m = /^!KEYWORDS\s+(.+)$/.exec(meta)))
    f.keywords.push(...m[1].split(',').map((s) => s.trim()).filter(Boolean));
  else if (/^(STEP|ROTSTEP)\b/.test(meta)) f.stepCount++;
  else if ((m = /^BFC\s+(.*)$/.exec(meta))) {
    const words = m[1].toUpperCase().split(/\s+/);
    if (words.includes('NOCERTIFY')) {
      f.certified = false;
      b.winding = null;
    } else if (words.includes('CERTIFY')) {
      f.certified = true;
      b.winding = words.includes('CW') ? 'CW' : 'CCW';
    } else if (f.certified) {
      if (words.includes('INVERTNEXT')) b.invertNext = true;
      if (words.includes('CW')) b.winding = 'CW';
      if (words.includes('CCW')) b.winding = 'CCW';
    }
  }
}

/** True for library-style files (parts, subparts, primitives), false for models. */
export function isPartFile(f: LDrawFile): boolean {
  const t = (f.orgType ?? '').toLowerCase().replace(/^unofficial_/, '');
  if (['part', 'subpart', 'primitive', '8_primitive', '48_primitive', 'shortcut', 'part alias', 'shortcut alias', 'part physical_colour', 'shortcut physical_colour'].includes(t))
    return true;
  if (t === 'model' || t === 'submodel') return false;
  if (/^(parts|p)\//.test(f.name)) return true;
  // raw geometry means a part, whatever the header says (inline custom parts in OMR files)
  if (f.lines.some((l) => l.kind === 3 || l.kind === 4)) return true;
  // an inline .dat without a model header is a custom part
  return !t && f.name.endsWith('.dat');
}
