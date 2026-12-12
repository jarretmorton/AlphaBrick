/** Tiny argv parser: positionals plus --flag and --key value. */
export interface Args {
  _: string[];
  flags: Record<string, string | true>;
}
export function parseArgs(argv: string[], valued: string[] = []): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2);
      if (v != null) out.flags[k] = v;
      else if (valued.includes(k) && i + 1 < argv.length) out.flags[k] = argv[++i];
      else out.flags[k] = true;
    } else out._.push(a);
  }
  return out;
}
export const str = (a: Args, k: string): string | undefined => (typeof a.flags[k] === 'string' ? (a.flags[k] as string) : undefined);
