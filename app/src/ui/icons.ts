/**
 * Line icons for the part card's tools and other buttons (24 x 24, drawn with currentColor).
 * The Color drop is filled with the part's own color.
 */
export type ToolIcon = 'alternates' | 'color' | 'rotate' | 'connect' | 'delete' | 'undo' | 'redo' | 'select' | 'copy' | 'submodel' | 'fullscreen' | 'exit-fullscreen' | 'sliders' | 'more' | 'close' | 'check' | 'dash';

const PATHS: Record<ToolIcon, string> = {
  alternates: '<path d="M4 8h13"/><path d="M14 5l3 3-3 3"/><path d="M20 16H7"/><path d="M10 13l-3 3 3 3"/>',
  color: '<path class="icon-fill" d="M12 3c0 0-6.5 7-6.5 11.5a6.5 6.5 0 0 0 13 0C18.5 10 12 3 12 3z"/>',
  rotate: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 3.5v4h-4"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  connect: '<path d="M12 2.5v7"/><path d="M9 6.8l3 3 3-3"/><rect x="4" y="15" width="16" height="6" rx="1"/><path d="M6.5 15v-2.2h3.5V15M14 15v-2.2h3.5V15"/>',
  delete: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l1 13h9l1-13"/><path d="M10.2 11v5.5M13.8 11v5.5"/>',
  undo: '<path d="M8 5L4 9l4 4"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-4"/>',
  redo: '<path d="M16 5l4 4-4 4"/><path d="M19.5 9H10a5.5 5.5 0 0 0 0 11h4"/>',
  select: '<path d="M4 8V4h4M16 4h4v4M4 16v4h4"/><path d="M17.5 14v7M14 17.5h7"/><path d="M9 12.5l2 2 4-4.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="1.5"/><path d="M15.5 8.5V5.5A1.5 1.5 0 0 0 14 4H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/>',
  submodel: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  fullscreen: '<path d="M4 9V4h5"/><path d="M15 4h5v5"/><path d="M20 15v5h-5"/><path d="M9 20H4v-5"/>',
  sliders: '<path d="M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20"/><circle cx="15" cy="7.5" r="2.5"/><circle cx="9" cy="16.5" r="2.5"/>',
  more: '<circle cx="5.5" cy="12" r="0.9" fill="currentColor"/><circle cx="12" cy="12" r="0.9" fill="currentColor"/><circle cx="18.5" cy="12" r="0.9" fill="currentColor"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  dash: '<path d="M6 12h12"/>',
  'exit-fullscreen': '<path d="M9 4v5H4"/><path d="M20 9h-5V4"/><path d="M15 20v-5h5"/><path d="M4 15h5v5"/>',
};

/** An icon as an inline SVG element; `fill` colors the Color drop. */
export function icon(name: ToolIcon, fill?: string): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
  const svg = wrap.firstElementChild as SVGSVGElement;
  if (fill) svg.querySelector('.icon-fill')?.setAttribute('fill', fill);
  return svg;
}
