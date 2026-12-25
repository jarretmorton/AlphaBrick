/** Ready, Lock and Unlock on a model's 3D tab. Each asks for a second tap. */
import { MOVES, type Move } from '../lib/set-state.ts';
import { STATE_LABEL, type ModelState } from '../lib/state.ts';
import { h, replace } from './dom.ts';

const LABEL: Record<Move, string> = { ready: 'Mark ready', draft: 'Back to draft', lock: 'Lock', unlock: 'Unlock' };
const ABOUT: Record<ModelState, string> = {
  draft: 'Open for building. Mark it ready when it is finished: it has to pass the file, collision and connection checks.',
  ready: 'Finished. Lock it to freeze it, or take it back to draft to keep building.',
  locked: 'Frozen: it can’t be edited or deleted. Changes go into a new copy.',
};
const CONFIRM_MS = 6000;

export function stateCard(state: ModelState, move: (m: Move) => Promise<void>): HTMLElement {
  const note = h('p', { class: 'hint', role: 'status' }, ABOUT[state]);
  const row = h('div', { class: 'actions' });
  let armed: Move | null = null;
  let busy: Move | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tap = async (m: Move) => {
    clearTimeout(timer);
    if (armed !== m) {
      armed = m;
      timer = setTimeout(() => ((armed = null), draw()), CONFIRM_MS);
      return draw();
    }
    armed = null;
    busy = m;
    draw();
    try {
      await move(m);
    } catch (e) {
      replace(note, h('span', { class: 'error', role: 'alert' }, `Not changed. ${(e as Error).message}`));
    }
    busy = null;
    draw();
  };
  function draw() {
    replace(
      row,
      ...MOVES[state].map((m) =>
        h('button', { type: 'button', class: m === 'ready' || m === 'lock' ? 'primary' : '', disabled: !!busy, onclick: () => void tap(m) }, busy === m ? 'Saving…' : armed === m ? `Tap again: ${LABEL[m].toLowerCase()}` : LABEL[m]),
      ),
    );
  }
  draw();
  return h('section', { class: 'draft-card state-card' }, h('h3', null, STATE_LABEL[state]), note, row);
}
