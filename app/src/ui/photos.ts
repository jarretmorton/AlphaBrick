/**
 * Photos tab: a model's reference photos as thumbnails; tap one to see it
 * full screen. In the full view: ‹ › or arrow keys or a swipe for the next
 * photo, tap the photo for its full size (scroll to look around), Escape,
 * × or a tap outside to close.
 */
import { photoLabel, type Photo } from '../lib/photos.ts';
import { errorBox, h } from './dom.ts';
import { icon } from './icons.ts';

export interface PhotoLoader {
  /** Object URL for a photo, loaded once and kept until dispose. */
  url(p: Photo): Promise<string>;
  dispose(): void;
}

export function photoLoader(load: (p: Photo) => Promise<Blob>): PhotoLoader {
  const urls = new Map<string, Promise<string>>();
  return {
    url(p) {
      let u = urls.get(p.path);
      if (!u) {
        urls.set(p.path, (u = load(p).then((b) => URL.createObjectURL(b))));
        u.catch(() => urls.delete(p.path));
      }
      return u;
    },
    dispose() {
      for (const u of urls.values()) void u.then((x) => URL.revokeObjectURL(x), () => {});
      urls.clear();
    },
  };
}

/** Thumbnails, each a button that opens the full view. */
export function photoGrid(photos: Photo[], slug: string, loader: PhotoLoader): HTMLElement {
  const grid = h('ul', { class: 'photo-grid' });
  photos.forEach((p, i) => {
    const img = h('img', { alt: photoLabel(p.name, slug), loading: 'lazy', decoding: 'async' });
    const fig = h('button', { type: 'button', class: 'photo-thumb loading', title: `Enlarge ${p.name}`, onclick: () => openLightbox(photos, i, slug, loader) }, img, h('span', { class: 'photo-label' }, photoLabel(p.name, slug)));
    loader.url(p).then(
      (u) => {
        img.src = u;
        fig.classList.remove('loading');
      },
      (err) => {
        fig.classList.remove('loading');
        fig.classList.add('failed');
        fig.title = `${p.name} did not load: ${(err as Error).message}`;
      },
    );
    grid.append(h('li', null, fig));
  });
  return grid;
}

/** Full-screen view of one photo, with the others a swipe away. Returns a close function. */
export function openLightbox(photos: Photo[], start: number, slug: string, loader: PhotoLoader): () => void {
  let i = start;
  const prevFocus = document.activeElement as HTMLElement | null;
  const img = h('img', { class: 'lb-img', alt: '' });
  const frame = h('div', { class: 'lb-frame' }, img);
  const caption = h('p', { class: 'lb-caption' });
  const prev = h('button', { type: 'button', class: 'lb-nav lb-prev', 'aria-label': 'Previous photo', onclick: () => show(i - 1) }, '‹');
  const next = h('button', { type: 'button', class: 'lb-nav lb-next', 'aria-label': 'Next photo', onclick: () => show(i + 1) }, '›');
  const closeBtn = h('button', { type: 'button', class: 'lb-close', 'aria-label': 'Close', onclick: () => close() }, icon('close'));
  const box = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo' }, frame, caption, prev, next, closeBtn);
  const many = photos.length > 1;
  prev.hidden = next.hidden = !many;

  function show(k: number) {
    i = (k + photos.length) % photos.length;
    const p = photos[i];
    const label = photoLabel(p.name, slug);
    box.classList.remove('zoomed');
    box.classList.add('loading');
    frame.querySelector('.error')?.remove();
    img.alt = label;
    img.removeAttribute('src');
    caption.textContent = `${label}${many ? ` · ${i + 1} of ${photos.length}` : ''} · ${p.name}`;
    loader.url(p).then(
      (u) => {
        if (photos[i] !== p) return;
        img.src = u;
        box.classList.remove('loading');
      },
      (err) => {
        if (photos[i] !== p) return;
        box.classList.remove('loading');
        frame.append(errorBox(err, []));
      },
    );
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' && many) show(i + 1);
    else if (e.key === 'ArrowLeft' && many) show(i - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  // tap the photo: full size (scrollable) and back; tap outside it: close
  box.addEventListener('click', (e) => {
    if (swiped) {
      swiped = false;
      return;
    }
    if (e.target === img) box.classList.toggle('zoomed');
    else if (e.target === box || e.target === frame) close();
  });
  // swipe left/right for the next photo (not while zoomed: then a drag scrolls)
  let x0: number | null = null;
  let swiped = false;
  box.addEventListener('pointerdown', (e) => {
    swiped = false;
    x0 = box.classList.contains('zoomed') ? null : e.clientX;
  });
  box.addEventListener('pointerup', (e) => {
    if (x0 == null || !many) return;
    const dx = e.clientX - x0;
    x0 = null;
    swiped = Math.abs(dx) > 50;
    if (swiped) show(dx < 0 ? i + 1 : i - 1);
  });

  function close() {
    document.removeEventListener('keydown', onKey, true);
    box.remove();
    document.body.classList.remove('lb-open');
    prevFocus?.focus?.();
  }

  document.addEventListener('keydown', onKey, true);
  document.body.append(box);
  document.body.classList.add('lb-open');
  show(start);
  closeBtn.focus();
  return close;
}
