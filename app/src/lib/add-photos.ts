/**
 * Add photos to a model's refs/ folder (DECISIONS J11a), one commit each
 * through the GitHub contents API. The lock and the names already taken are
 * read fresh before every photo; a locked model is never changed, and no file
 * is ever replaced.
 */
import { GitHubError, type GitHubClient } from './github.ts';
import { photoFileName, type PhotoTag } from './photos.ts';
import { readBuildYaml } from '../source.ts';

export interface TaggedPhoto {
  file: File;
  tag: PhotoTag;
}

/** Saves the photos in order. `onSaved` hears of each one, so a failure part way leaves the saved ones known. */
export async function addPhotos(client: GitHubClient, slug: string, photos: TaggedPhoto[], onSaved: (p: TaggedPhoto, name: string) => void = () => {}): Promise<string[]> {
  const branch = await client.branch();
  const saved: string[] = [];
  for (const p of photos) {
    const bytes = new Uint8Array(await p.file.arrayBuffer());
    for (let attempt = 0; ; attempt++) {
      const [yaml, refs] = await Promise.all([client.text(`models/${slug}/build.yaml`, branch), client.list(`models/${slug}/refs`, branch)]);
      if (yaml && readBuildYaml(yaml).locked) throw new Error(`models/${slug} is locked, so no photos are added to it.`);
      const name = photoFileName(p.tag, p.file, [...(refs ?? []).map((e) => e.name), ...saved]);
      const what = p.tag === 'other' ? 'reference photo' : `${p.tag} photo`;
      try {
        await client.createFile(branch, `models/${slug}/refs/${name}`, bytes, `${slug}: add ${what} refs/${name}\n\nAdded from the AlphaBrick app.`);
        saved.push(name);
        onSaved(p, name);
        break;
      } catch (e) {
        // the branch moved, or the name was taken meanwhile: look again
        if (e instanceof GitHubError && e.kind === 'conflict' && attempt < 2) continue;
        throw e;
      }
    }
  }
  return saved;
}
