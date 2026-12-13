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
