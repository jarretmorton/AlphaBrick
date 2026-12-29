/**
 * Collision test for a placed part against others with the checker's own L2 rules:
 * meshes shrunk by DEFAULT_INSET, clips and sockets at COMPLIANT_INSET,
 * flexible and minifig parts exempt. Meshes and their BVHs are cached per
 * part for the life of the model.
 */
import {
  checkL2,
  COMPLIANT_DESCRIPTION,
  COMPLIANT_INSET,
  DEFAULT_INSET,
  figurePair,
  FLEXIBLE_DESCRIPTION,
  MeshStore,
  MINIFIG_DESCRIPTION,
  partDescription,
} from '@alphabrick/check';
import type { Mat, PartInstance, Resolver } from '@alphabrick/core';

type Placed = { part: string; matrix: Mat };
/** Whether part `a` collides with any of `others`. */
export type Collider = (a: Placed, others: Placed[]) => boolean;

export function makeCollider(resolver: Resolver): Collider {
  const store = new MeshStore(resolver, DEFAULT_INSET);
  const compliantStore = new MeshStore(resolver, Math.max(COMPLIANT_INSET, DEFAULT_INSET));
  const desc = (part: string) => partDescription(resolver, part);
  const opts = {
    exempt: ({ part }: PartInstance) => FLEXIBLE_DESCRIPTION.test(desc(part)) || MINIFIG_DESCRIPTION.test(desc(part)),
    exemptPair: (a: string, b: string) => figurePair(desc(a), desc(b)),
    compliant: { test: (part: string) => COMPLIANT_DESCRIPTION.test(desc(part)), store: compliantStore },
  };
  const inst = (id: number, x: { part: string; matrix: Mat }) =>
    ({ id, part: x.part, matrix: x.matrix, color: 16, path: [], file: '', line: 0, step: 0, topLine: 0, origin: 'official' }) as PartInstance;
  // pair by pair, so collisions among the others (already in the model) do not count
  return (a, others) => {
    const ia = inst(0, a);
    return others.some((b) => checkL2(store, [ia, inst(1, b)], opts).pairs.length > 0);
  };
}
