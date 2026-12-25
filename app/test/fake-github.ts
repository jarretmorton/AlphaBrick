/** A small GitHub: branches, commits, trees and blobs, with the API calls the app makes. */
import { createHash } from 'node:crypto';
import { fromBase64, toBase64 } from '../src/lib/github.ts';

type Tree = Map<string, string>;
interface Commit {
  tree: Tree;
  parents: string[];
  message: string;
}

export class FakeGitHub {
  readonly commits = new Map<string, Commit>();
  readonly blobs = new Map<string, Uint8Array>();
  readonly trees = new Map<string, Tree>();
  readonly refs = new Map<string, string>();
  /** Every request answered, "METHOD path status". */
  readonly log: string[] = [];
  /** Answer the next requests that match with this instead (null: the network is down). */
  intercept: ((method: string, path: string) => Response | null | undefined) | null = null;
  private n = 0;

  constructor(files: Record<string, string>) {
    const tree: Tree = new Map(Object.entries(files).map(([p, t]) => [p, this.blob(new TextEncoder().encode(t))]));
    this.refs.set('main', this.commit(tree, [], 'start'));
  }

  blob(bytes: Uint8Array): string {
    const sha = createHash('sha1').update(bytes).digest('hex');
    this.blobs.set(sha, bytes);
    return sha;
  }
  commit(tree: Tree, parents: string[], message: string): string {
    const sha = createHash('sha1').update(`${this.n++}${message}`).digest('hex');
    this.commits.set(sha, { tree, parents, message });
    this.trees.set(`t${sha}`, tree);
    return sha;
  }
  read(branch: string, path: string): string | null {
    const b = this.commits.get(this.refs.get(branch) ?? '')?.tree.get(path);
    return b ? new TextDecoder().decode(this.blobs.get(b)!) : null;
  }
  /** Push one file to a branch, as Claude's side does. */
  push(branch: string, path: string, text: string, message: string): string {
    const head = this.refs.get(branch) ?? this.refs.get('main')!; // a new branch starts from main
    const tree = new Map(this.commits.get(head)!.tree).set(path, this.blob(new TextEncoder().encode(text)));
    const c = this.commit(tree, [head], message);
    this.refs.set(branch, c);
    return c;
  }
  ancestors(sha: string): Set<string> {
    const out = new Set<string>();
    const todo = [sha];
    while (todo.length) {
      const s = todo.shift()!;
      if (out.has(s)) continue;
      out.add(s);
      todo.push(...(this.commits.get(s)?.parents ?? []));
    }
    return out;
  }

  readonly fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    const path = decodeURIComponent(u.pathname).replace(/^\/repos\/[^/]+\/[^/]+/, '');
    const forced = this.intercept?.(method, path);
    if (forced === null) throw new TypeError('Failed to fetch');
    const res = forced ?? this.answer(method, path, u, new Headers(init.headers), init.body ? JSON.parse(String(init.body)) : null);
    this.log.push(`${method} ${path} ${res.status}`);
    return res;
  };

  private answer(method: string, path: string, u: URL, headers: Headers, body: any): Response {
    const json = (j: unknown, status = 200, etag?: string) => new Response(status === 304 ? null : JSON.stringify(j), { status, headers: { 'content-type': 'application/json', ...(etag ? { etag } : {}) } });
    const no = (status: number, message: string) => json({ message }, status);
    const at = (ref: string | null) => this.commits.get(this.refs.get(ref ?? 'main') ?? ref ?? '');
    let m: RegExpExecArray | null;
    if (path === '') return json({ full_name: 'me/builds', private: true, default_branch: 'main' });
    if ((m = /^\/git\/ref\/heads\/(.+)$/.exec(path))) {
      const sha = this.refs.get(m[1]);
      if (!sha) return no(404, 'Not Found');
      if (headers.get('if-none-match') === `"${sha}"`) return json(null, 304);
      return json({ object: { sha } }, 200, `"${sha}"`);
    }
    if ((m = /^\/git\/matching-refs\/heads\/(.+)$/.exec(path))) {
      const list = [...this.refs].filter(([b]) => b.startsWith(m![1])).map(([b, sha]) => ({ ref: `refs/heads/${b}`, object: { sha } }));
      const etag = `"${JSON.stringify(list).length}-${list.map((r) => r.object.sha).join()}"`;
      return headers.get('if-none-match') === etag ? json(null, 304) : json(list, 200, etag);
    }
    if (method === 'POST' && path === '/git/refs') {
      const b = String(body.ref).replace('refs/heads/', '');
      if (this.refs.has(b)) return no(422, 'Reference already exists');
      this.refs.set(b, body.sha);
      return json({}, 201);
    }
    if (method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(path))) {
      if (!this.ancestors(body.sha).has(this.refs.get(m[1])!)) return no(422, 'Update is not a fast forward');
      this.refs.set(m[1], body.sha);
      return json({});
    }
    if ((m = /^\/git\/commits\/(\w+)$/.exec(path))) return json({ message: this.commits.get(m[1])!.message, tree: { sha: `t${m[1]}` } });
    if (method === 'POST' && path === '/git/commits') {
      const sha = this.commit(this.trees.get(body.tree)!, body.parents, body.message);
      return json({ sha }, 201);
    }
    if (method === 'POST' && path === '/git/blobs') return json({ sha: this.blob(fromBase64(body.content)) }, 201);
    if (method === 'POST' && path === '/git/trees') {
      const t = new Map(this.trees.get(body.base_tree)!);
      for (const e of body.tree) if (e.sha) t.set(e.path, e.sha); else t.delete(e.path);
      const sha = `tree${this.n++}`;
      this.trees.set(sha, t);
      return json({ sha }, 201);
    }
    if ((m = /^\/compare\/(.+)\.\.\.(.+)$/.exec(path))) {
      const a = this.ancestors(m[1]);
      return json({ merge_base_commit: { sha: [...this.ancestors(m[2])].find((s) => a.has(s)) } });
    }
    if (path === '/commits') return json([]);
    if ((m = /^\/contents\/(.*)$/.exec(path))) {
      const file = m[1];
      if (method === 'PUT') {
        const head = this.refs.get(body.branch);
        if (!head) return no(404, 'Branch not found');
        const cur = this.commits.get(head)!.tree.get(file);
        if ((cur ?? undefined) !== (body.sha ?? undefined)) return no(cur && !body.sha ? 422 : 409, 'does not match');
        const text = new TextDecoder().decode(fromBase64(body.content));
        const commit = this.push(body.branch, file, text, body.message);
        return json({ commit: { sha: commit }, content: { sha: this.commits.get(commit)!.tree.get(file) } });
      }
      const tree = at(u.searchParams.get('ref'))?.tree;
      const sha = tree?.get(file);
      if (!sha) {
        const kids = new Map<string, unknown>();
        for (const p of tree?.keys() ?? []) if (p.startsWith(file ? `${file}/` : '')) {
          const [name, ...rest] = p.slice(file ? file.length + 1 : 0).split('/');
          kids.set(name, { name, path: file ? `${file}/${name}` : name, type: rest.length ? 'dir' : 'file', sha: 'x', size: 1 });
        }
        return kids.size ? json([...kids.values()]) : no(404, 'Not Found');
      }
      const bytes = this.blobs.get(sha)!;
      if (headers.get('accept')?.includes('raw')) return new Response(bytes as BodyInit, { headers: { etag: `"${sha}"` } });
      return json({ type: 'file', sha, encoding: 'base64', content: toBase64(bytes) });
    }
    return no(500, `not faked: ${method} ${path}`);
  }
}
