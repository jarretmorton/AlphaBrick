import { vi } from 'vitest';

/**
 * Opens the included model as a site without its packed copy does: from model.mpd
 * alone, with no part library to reach, so tests never use the network.
 */
export function noNetwork() {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
}
