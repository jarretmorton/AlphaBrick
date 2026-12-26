import { h } from './dom.ts';

/**
 * A question on the page, in place of the browser's confirm(). It fills `slot`
 * (put it under the button that asked) with the text, the button that says yes
 * and Cancel, which has the focus. Escape is Cancel. A slot cleared before an
 * answer counts as no answer: the promise stays open and nothing happens. `danger` is for a yes that loses
 * work: the box is tinted red and the button solid red.
 */
export function ask(slot: HTMLElement, o: { text: string; yes: string; danger?: boolean }): Promise<boolean> {
  const opener = document.activeElement as HTMLElement | null;
  return new Promise((resolve) => {
    const answer = (yes: boolean) => {
      slot.replaceChildren();
      if (!yes && opener?.isConnected) opener.focus();
      resolve(yes);
    };
    const cancel = h('button', { type: 'button', class: 'small', onclick: () => answer(false) }, 'Cancel');
    const box = h(
      'div',
      {
        class: o.danger ? 'ask loses' : 'ask',
        role: 'group',
        'aria-label': o.yes,
        onkeydown: (e: KeyboardEvent) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation(); // the page's own Escape would close the tool behind it
          e.preventDefault();
          answer(false);
        },
      },
      // blank lines in the text separate paragraphs
      o.text.split('\n\n').map((t) => h('p', null, t)),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: `small ${o.danger ? 'danger' : 'primary'}`, onclick: () => answer(true) }, o.yes), cancel),
    );
    slot.replaceChildren(box);
    box.scrollIntoView?.({ block: 'nearest' });
    cancel.focus({ preventScroll: true });
  });
}
