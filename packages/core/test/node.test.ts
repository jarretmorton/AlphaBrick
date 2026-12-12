import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultShadowLibrary } from '../src/node.ts';

describe('connection overrides', () => {
  it('connections/<set>/parts/*.dat replace the Shadow file of the same name', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'conn-'));
    mkdirSync(join(dir, 'spike', 'parts'), { recursive: true });
    writeFileSync(
      join(dir, 'spike', 'parts', 'u9363.dat'),
      '0 Hub override\n0 !LDCAD SNAP_CYL [gender=F] [caps=none] [secs=R 6 20] [pos=0 0 0]\n0 !LDCAD SNAP_CYL [gender=F] [caps=none] [secs=R 6 20] [pos=10 0 0]\n',
    );
    const lib = defaultShadowLibrary({ cache: join(dir, 'cache'), connections: [join(dir, 'spike')] });
    const metas = await lib.load('parts/U9363.DAT');
    expect(metas).toHaveLength(2);
  });
});
