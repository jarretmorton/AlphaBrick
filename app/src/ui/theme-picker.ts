import { loadThemeMode, setThemeMode, THEME_MODES, type ThemeMode } from '../lib/theme.ts';
import { h } from './dom.ts';

/** Appearance: Light · Dark · System, applied at once and kept on this device. */
export function themePicker(): HTMLElement {
  const buttons = THEME_MODES.map((m) =>
    h('button', { type: 'button', 'data-mode': m.id, 'aria-pressed': 'false', onclick: () => pick(m.id) }, m.label),
  );
  const mark = (mode: ThemeMode) => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  const pick = (mode: ThemeMode) => {
    setThemeMode(mode);
    mark(mode);
  };
  mark(loadThemeMode());
  return h(
    'div',
    { class: 'theme-picker' },
    h('span', { class: 'label', id: 'theme-label' }, 'Appearance'),
    h('div', { class: 'segmented', role: 'group', 'aria-labelledby': 'theme-label' }, buttons),
    h('p', { class: 'hint' }, 'System follows this device’s light or dark setting.'),
  );
}
