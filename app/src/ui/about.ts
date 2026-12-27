import { h } from './dom.ts';
import { versionEl } from './version.ts';

/** About, folded at the bottom of Settings (it was a page of its own until app 0.24.0; #/about still lands here). */
export function aboutSection(): HTMLElement {
  return h(
    'details',
    { class: 'about prose', id: 'about' },
    h('summary', null, 'About'),
    h('p', { class: 'version-line' }, 'AlphaBrick ', versionEl()),
    h('p', { class: 'tagline' }, 'A brick-compatible viewer.'),
    h('p', null, 'AlphaBrick is a personal, brick-compatible CAD toolkit. This viewer opens models from a private builds repo: 3D view, step-by-step instructions, parts lists with BrickLink wanted-list and CSV export, check results and part-level diffs between commits.'),
    h('p', null, 'The icon is Alphy, the mascot: a small robot built from real bricks, and modelled in the builds repo like any other model.'),
    h('p', null, 'Source code: ', h('a', { href: 'https://github.com/jarretmorton/AlphaBrick' }, 'github.com/jarretmorton/AlphaBrick'), ' (MIT license).'),
    h('h3', null, 'Credits'),
    h(
      'ul',
      null,
      h('li', null, h('a', { href: 'https://www.ldraw.org' }, 'LDraw'), ': the parts library and file format. LDraw parts are licensed under ', h('a', { href: 'https://creativecommons.org/licenses/by/4.0/' }, 'CC BY 4.0'), ' (authors are named in each part file). “LDraw” is a trademark of the Estate of James Jessiman.'),
      h('li', null, h('a', { href: 'https://github.com/RolandMelkert/LDCadShadowLibrary' }, 'LDCad Shadow Library'), ' by Roland Melkert and contributors: connection data, licensed under ', h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/' }, 'CC BY-SA 4.0'), '.'),
      h('li', null, h('a', { href: 'https://rebrickable.com' }, 'Rebrickable'), ': part and color cross-references, set inventories and the part pictures in the Alternates picker.'),
      h('li', null, h('a', { href: 'https://threejs.org' }, 'three.js'), ' (MIT) for 3D rendering.'),
    ),
    h('h3', null, 'Trademarks'),
    h('p', { class: 'disclaimer' }, 'LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize or endorse this app. AlphaBrick is an independent, brick-compatible project and is not affiliated with the LEGO Group. BrickLink is a trademark of the LEGO Group.'),
    h('h3', null, 'Your data'),
    h('p', null, 'The app has no server. Your GitHub token and settings stay in this browser’s storage on this device, and requests go straight from your browser to the GitHub API.'),
  );
}
