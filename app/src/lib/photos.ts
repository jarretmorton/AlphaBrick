/**
 * Reference photos: the images in a model's refs/ folder (photos and
 * screenshots it was built from). The check Action resizes ones over
 * 1600 px or 400 KB, so the app shows them as they are.
 */

export interface Photo {
  /** File name, e.g. "alphy-front.jpg". */
  name: string;
  /** Repo path, e.g. "models/alphy/refs/alphy-front.jpg". */
  path: string;
  size: number;
}

/** Formats browsers show; HEIC only in Safari, so it is listed but may not draw elsewhere. */
export const IMAGE_RE = /\.(jpe?g|png|webp|gif|avif|heic)$/i;

/**
 * The capture guide (DECISIONS J11a): three views, asked for but never
 * required. A photo's view is a word in its file name.
 */
export const VIEWS = ['front', 'side', 'top'] as const;
export type PhotoView = (typeof VIEWS)[number];
export type PhotoTag = PhotoView | 'other';

const VIEW_WORDS: Record<string, PhotoView> = { front: 'front', side: 'side', left: 'side', right: 'side', top: 'top' };

/** "alphy-front.jpg" → front, "Left side.png" → side, "IMG_2041.JPG" → other. */
export function photoTag(name: string): PhotoTag {
  for (const w of name.replace(/\.[^.]+$/, '').toLowerCase().split(/[^a-z]+/)) if (Object.hasOwn(VIEW_WORDS, w)) return VIEW_WORDS[w];
  return 'other';
}

export function missingViews(names: string[]): PhotoView[] {
  const have = new Set(names.map(photoTag));
  return VIEWS.filter((v) => !have.has(v));
}

/** "missing: side, top", or '' when all three views are there. */
export function missingNote(names: string[]): string {
  const m = missingViews(names);
  return m.length ? `missing: ${m.join(', ')}` : '';
}

/** File types the app adds: ones every browser shows (iPhones hand over a JPEG when HEIC is not asked for). */
const ADD_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const ADD_ACCEPT = Object.keys(ADD_TYPES).join(',');

/** Extension for a picked file, from its type or else its name; null when it is not a photo the app adds. */
export function photoExt(file: { name: string; type?: string }): string | null {
  if (file.type) return ADD_TYPES[file.type.toLowerCase()] ?? null;
  const e = file.name.match(/\.([a-z]+)$/i)?.[1].toLowerCase() ?? '';
  return e === 'jpeg' ? 'jpg' : Object.values(ADD_TYPES).includes(e) ? e : null;
}

/**
 * Name in refs/ for a tagged photo: front.jpg, side.jpg, top.jpg, or for
 * "other" its own name in lowercase with hyphens (IMG_2041.JPG → img-2041.jpg).
 * A name already taken, with any extension, gets a number: front-2.jpg.
 */
export function photoFileName(tag: PhotoTag, file: { name: string; type?: string }, taken: string[]): string {
  const ext = photoExt(file);
  if (!ext) throw new Error(`${file.name} is not a JPEG, PNG or WebP photo.`);
  let base: string = tag;
  if (tag === 'other') {
    base = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    // tagged "other", so its name must not say front, side or top
    if (!base || photoTag(base) !== 'other') base = 'photo';
  }
  const used = new Set(taken.map((n) => n.toLowerCase().replace(/\.[^.]+$/, '')));
  let name = base;
  for (let k = 2; used.has(name); k++) name = `${base}-${k}`;
  return `${name}.${ext}`;
}

/** "alphy-front.jpg" in alphy → "Front"; "IMG_2041.JPG" → "IMG 2041". */
export function photoLabel(name: string, slug: string): string {
  let base = name.replace(/\.[^.]+$/, '');
  const prefix = `${slug}-`;
  if (base.toLowerCase().startsWith(prefix.toLowerCase()) && base.length > prefix.length) base = base.slice(prefix.length);
  const label = base.replace(/[-_]+/g, ' ').trim();
  return label ? label[0].toUpperCase() + label.slice(1) : name;
}

/**
 * Images only, in the order build.yaml `sources:` lists them (the order they
 * were described in, e.g. front, side, back), then the rest by name.
 */
export function orderPhotos<T extends { name: string; type?: string }>(entries: T[], sources: string[] = []): T[] {
  const rank = new Map<string, number>();
  sources.forEach((s, i) => {
    const base = s.split('/').pop()!.toLowerCase();
    if (!rank.has(base)) rank.set(base, i);
  });
  const key = (e: T) => rank.get(e.name.toLowerCase()) ?? Infinity;
  return entries
    .filter((e) => (e.type == null || e.type === 'file') && IMAGE_RE.test(e.name))
    .sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
