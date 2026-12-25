import { describe, expect, it, vi } from 'vitest';
import { mainScript, onMissingPiece, updatedNote } from '../src/lib/update.ts';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const run = async (outdated: boolean, saved: boolean) => {
  const h = { settle: vi.fn(async () => saved), say: vi.fn(), reload: vi.fn(), store: store(), outdated: async () => outdated };
  await onMissingPiece(h);
  return h;
};

describe('a page left open across a release', () => {
  it('reads the main script', () => {
    expect(mainScript('<script type="module" crossorigin src="./assets/index-B_1-x.js"></script>')).toBe('assets/index-B_1-x.js');
    expect(mainScript('<script type="module" src="/src/main.ts"></script>')).toBeNull();
  });
  it('saves, reloads and says so once', async () => {
    const h = await run(true, true);
    expect(h.reload).toHaveBeenCalledOnce();
    expect(updatedNote(h.store)).toMatch(/was updated/);
    expect(updatedNote(h.store)).toBeNull();
  });
  it('never reloads over unsaved work, or when nothing was released', async () => {
    const unsaved = await run(true, false);
    expect(unsaved.reload).not.toHaveBeenCalled();
    expect(unsaved.say).toHaveBeenCalledWith(expect.stringMatching(/Save your changes/));
    const offline = await run(false, true);
    expect(offline.reload).not.toHaveBeenCalled();
    expect(offline.settle).not.toHaveBeenCalled();
  });
});
