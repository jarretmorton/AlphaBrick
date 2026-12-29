/**
 * One model: 3D view, steps, parts list and export, check results, diff.
 * The model is fetched and parsed once; tabs, submodel and step changes only
 * rewrite instance buffers.
 */
import { apply, canonicalName, identity, invert, isSubmodel, mergeModels, mul, parseLDraw, type Mat, type Vec3, type PartInstance, type RefLine } from '@alphabrick/core';
import { readCheck, type CheckItem, type CheckLevel, type CheckPartRef, type CheckSummary } from '../lib/check.ts';
import { diffParts, type DiffKind } from '../lib/diff.ts';
import { GitHubError, type CommitInfo } from '../lib/github.ts';
import { LibrarySource, SITE_PARTS } from '../lib/library.ts';
import { loadModel, partsByStep, type LoadedModel } from '../lib/model.ts';
import { checkedAs, issueInstanceIds, offersAlternates, refInstanceIds } from '../lib/issue-parts.ts';
import { baseCandidates, loadPartIndex } from '../lib/part-index.ts';
import { groupKey, readLooseOk, type LooseApproval } from '../lib/loose.ts';
import type { Collider } from '../lib/collide.ts';
import type { ConnectCandidate } from '../lib/connect.ts';
import { boxCentre, parseStep, rotateAbout, tidy, translation, worldBox, type RotateAxis } from '../lib/edit.ts';
import { copySpot } from '../lib/copy-spot.ts';
import { colorWarnings, groupColors, l4Warning, readOnlyColor, sameColorRefs, sharedSubmodels, type PickColor, type Produced } from '../lib/color-edit.ts';
import { EDGE_COLOR, MAIN_COLOR } from '../lib/colors.ts';
import { DraftSession, draftBlocked, NoModelError, opensAsDraft, type DraftStatus, type RemoteChange } from '../lib/draft.ts';
import { addPartLine, addPartLines, changeSummary, partChanges } from '../lib/draft-edit.ts';
import { addStep, dropUnused, freeTitle, joinStep, makeSubmodel, moveStep, moveToStep, renameSubmodel, ungroup, usesOf, writtenSteps, type TextEdit } from '../lib/submodels.ts';
import { LiveCheck, type LiveResult } from '../lib/live-check.ts';
import { saveEdits } from '../lib/save.ts';
import { applyEdits, colorCode, editKind, editSummary, readAlternates, readSources, saveMode, type LineEdit } from '../lib/swap.ts';
import { buildPartRows, toBrickLinkXml, toCsv, type PartMap, type PartRow } from '../lib/parts.ts';
import { backgroundFor, effectiveEdges, loadRender, saveRender, type RenderSettings } from '../lib/render-settings.ts';
import { addPhotos } from '../lib/add-photos.ts';
import { missingNote, type Photo } from '../lib/photos.ts';
import { loadSettings } from '../lib/settings.ts';
import { currentTheme } from '../lib/theme.ts';
import { blockingLine, checkResult } from '../lib/state.ts';
import { isVerdict, runLabel, runsTitle, scoreHistory, VERDICT_DESC, VERDICT_LABEL, VerdictIndex, type VerdictEntry, type VerdictRecord } from '../lib/verdicts.ts';
import { DemoSource, readBuildYaml, RepoSource, type BuildInfo, type ModelSource } from '../source.ts';
import { looksSame } from '../viewer/partgeom.ts';
import { ModelScene, partGeometry, type InstanceState } from '../viewer/scene.ts';
import { AXIS_COLORS, RotateGuide } from '../viewer/rotate-guide.ts';
import { View3D } from '../viewer/view3d.ts';
import { checkBadge, pendingCheckBadge, stateBadge } from './badges.ts';
import { partPicker, type SwapScope } from './part-picker.ts';
import { addPhotosPanel } from './add-photos.ts';
import { moveModel, type Move } from '../lib/set-state.ts';
import { modelState } from '../lib/state.ts';
import { buildWithClaude } from './new-model.ts';
import { stateCard } from './state-card.ts';
import { readTime, StageLog } from './stage-log.ts';
import { ask } from './ask.ts';
import { draftActions, draftBar, draftCard, draftHelp, remoteText } from './draft-bar.ts';
import { partPalette, type Palette } from './palette.ts';
import { PartDrag, type Drop } from './part-drag.ts';
import { photoGrid, photoLoader } from './photos.ts';
import { renderPanel } from './render-panel.ts';
import { icon, type ToolIcon } from './icons.ts';
import { append, copyText, download, errorBox, fmtMs, h, replace, scroller, swatch } from './dom.ts';

export type Tab = 'view' | 'steps' | 'parts' | 'photos' | 'check' | 'diff';
/** Sent when a model's state changed: the page opens it again and says the event's text. */
export const REOPEN = 'alphabrick:reopen';

export const TABS: { id: Tab; label: string }[] = [
  { id: 'view', label: '3D' },
  { id: 'steps', label: 'Steps' },
  { id: 'parts', label: 'Parts' },
  { id: 'photos', label: 'Photos' },
  { id: 'check', label: 'Check' },
  { id: 'diff', label: 'Diff' },
];

export interface ModelRoute {
  kind: 'repo' | 'demo';
  slug: string;
  tab: Tab;
  file?: string;
  step?: number;
  /** The model's shared draft instead of the saved version. */
  draft?: boolean;
  /** The saved version, for a model that would open ready to build on. */
  saved?: boolean;
}

export function routeHash(r: ModelRoute): string {
  const q = new URLSearchParams();
  if (r.draft) q.set('draft', '1');
  else if (r.saved) q.set('saved', '1');
  if (r.file) q.set('file', r.file);
  if (r.step != null) q.set('step', String(r.step + 1));
  const qs = q.toString();
  return `#/${r.kind}/${encodeURIComponent(r.slug)}/${r.tab}${qs ? `?${qs}` : ''}`;
}

export interface Timing {
  start: number;
  fetch?: number;
  parse?: number;
  meshes?: number;
  firstFrame?: number;
  total?: number;
  bytes?: number;
  parts?: number;
  distinctParts?: number;
  triangles?: number;
  cached?: boolean;
}

declare global {
  interface Window {
    __alphabrick?: { timing: Timing; error?: string; empty?: boolean };
  }
}

const FADE = 0.6;
const DIFF_COLORS: Record<DiffKind, number> = { same: 0xb0b4ba, added: 0x16a34a, removed: 0xdc2626, moved: 0xf59e0b, recolored: 0x7c3aed };
const DIFF_LABELS: Record<DiffKind, string> = { same: 'unchanged', added: 'added', removed: 'removed', moved: 'moved', recolored: 'recolored' };

let partMapPromise: Promise<PartMap | null> | null = null;
/** data/part-map.json is bundled when it exists in the repo at build time. */
function loadPartMap(): Promise<PartMap | null> {
  if (!partMapPromise) {
    const mods = import.meta.glob('../../../data/part-map.json', { import: 'default' }) as Record<string, () => Promise<PartMap>>;
    const f = Object.values(mods)[0];
    partMapPromise = f ? f().catch(() => null) : Promise.resolve(null);
  }
  return partMapPromise;
}

/** A part-card tool button: its icon, and its word on screens wider than a phone (the name is always its accessible label). */
const times = (n: number) => (n === 1 ? 'once' : `${n} times`);

function tool(name: ToolIcon, label: string, word: string, onclick: () => void, fill?: string, cls = '') {
  return h('button', { type: 'button', class: `small tool-btn ${cls}`.trim(), 'aria-label': label, title: label, 'data-tool': name, onclick }, icon(name, fill), h('span', { class: 'tool-word' }, word));
}

export class ModelPage {
  readonly el: HTMLElement;
  route: ModelRoute;
  private source: ModelSource;
  private stage: HTMLElement;
  private panel: HTMLElement;
  private tabsEl: HTMLElement;
  private fileSelect: HTMLSelectElement;
  private infoCard: HTMLElement;
  /** Says which submodel is open in a shared draft, under any part's card. */
  private insideEl: HTMLElement;
  private overlay: HTMLElement;
  private view: View3D | null = null;
  private model: LoadedModel | null = null;
  private packedFile: 'packed.mpd' | 'model.mpd' = 'packed.mpd';
  private scenes = new Map<string, ModelScene>();
  private diffScene: ModelScene | null = null;
  /** Re-applies the diff colors (after a theme change). */
  private diffApply: (() => void) | null = null;
  /** 3D view settings (per device) and their panel, opened from the sliders on the 3D view. */
  private renderSettings: RenderSettings = loadRender();
  private renderPanelEl: { el: HTMLElement; redraw: () => void } | null = null;
  private renderBtn: HTMLButtonElement;
  private current: ModelScene | null = null;
  private timing: Timing = { start: performance.now() };
  private check: Promise<CheckSummary | null> | null = null;
  private disposed = false;
  private picked: PartInstance | null = null;
  /** Library geometry for swapped-in parts; fetches nothing until a swap. */
  private library = new LibrarySource();
  /** Lines changed and not saved yet: their model file, and the part and matrix model.mpd has. */
  private edits = new Map<RefLine, { file: string; part: string; matrix: Mat; color: number }>();
  /** Floating groups approved on this page and not saved yet (build.yaml loose_ok:), by group key. */
  private pendingLoose = new Map<string, LooseApproval>();
  /** Redraw each loose-review box on the Check tab, by group key. */
  private looseDraws = new Map<string, (note?: Node) => void>();
  /** One entry per step, for Undo: the lines as they were before it, or a loose approval it added. */
  private undoStack: ({ before: string; after: string } | { lines: { ref: RefLine; part: string; matrix: Mat; color: number; hidden: string | null }[] } | { loose: string })[] = [];
  /** Steps of the shared draft that Undo took back, for Redo; a new step clears it. */
  private redoStack: { before: string; after: string }[] = [];
  /** The open tool panel (Alternates, Color, Rotate or Connect). */
  private toolEl: HTMLElement | null = null;
  private saveBar: HTMLElement;
  private saving = false;
  private unloadGuard = (e: BeforeUnloadEvent) => {
    if (this.edits.size || this.pendingLoose.size || this.draft?.dirty) e.preventDefault();
  };
  private highlight: Set<string> | null = null;
  /** Parts of the check issue being shown (whole-build instance ids). */
  private issueIds: Set<number> | null = null;
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);
  /** Full screen: the 3D view fills the window (and the screen, where the browser allows it). */
  private fullscreen = false;
  private fsBtn: HTMLButtonElement;
  /** Step controls over the view in full screen, on the Steps tab. */
  private fsBar: HTMLElement;
  /** The browser left full screen on its own (Esc, back gesture): leave ours too. */
  private fsChange = () => {
    if (this.fullscreen && !document.fullscreenElement) this.setFullscreen(false);
  };
  /** Desktop layout (3D view beside the side panel); matches the CSS breakpoint. */
  private wide = matchMedia('(min-width: 900px)');
  /** Re-place an open settings panel when the window crosses the phone/desktop width. */
  private wideHandler = () => {
    if (this.renderPanelEl) this.toggleRenderPanel(true);
  };
  /** State and check badges in the header; the failing-check line under them. */
  private badgesEl: HTMLElement;
  /** build.yaml's title wins over the model file's own (Studio exports say "Untitled Model"). */
  private buildTitle?: string;
  private modelTitle?: string;
  private checkLineEl: HTMLElement;
  /** Reference photos (refs/): listed once, images loaded once per page. */
  private photoList: Promise<Photo[]> | null = null;
  private photos = photoLoader((p) => this.source.photo(p));
  /** Floating groups approved as loose (build.yaml loose_ok:, plus approvals made on this page): group → date. */
  private looseOk = new Map<string, string>();

  constructor(route: ModelRoute) {
    this.route = route;
    this.source = route.kind === 'demo' ? new DemoSource() : new RepoSource(loadSettings(localStorage));
    this.fileSelect = h('select', { class: 'file-select', 'aria-label': 'Model or submodel', onchange: () => this.go({ file: this.fileSelect.value || undefined, step: undefined }) });
    this.fileSelect.hidden = true;
    this.overlay = h('div', { class: 'overlay' }, h('div', { class: 'spinner' }), 'Loading…');
    this.infoCard = h('div', { class: 'info-card', hidden: true });
    this.insideEl = h('div', { class: 'info-card inside-card', hidden: true });
    this.renderBtn = h('button', { type: 'button', class: 'render-toggle', 'aria-label': '3D view settings', title: '3D view settings', 'aria-expanded': 'false', hidden: true, onclick: () => this.toggleRenderPanel() }, icon('sliders'));
    this.saveBar = h('div', { class: 'save-bar', hidden: true, role: 'status' });
    this.fsBtn = h('button', { type: 'button', class: 'fs-toggle', 'aria-label': 'Full screen', title: 'Full screen', 'aria-pressed': 'false', hidden: true, onclick: () => this.setFullscreen(!this.fullscreen) }, icon('fullscreen'));
    this.fsBar = h('div', { class: 'fs-steps', hidden: true });
    this.stage = h('div', { class: 'stage' }, this.log.el, this.overlay, this.infoCard, this.insideEl, this.saveBar, this.renderBtn, this.fsBtn, this.fsBar);
    this.tabsEl = h('nav', { class: 'tabs', role: 'tablist' });
    this.panel = h('div', { class: 'panel' });
    this.badgesEl = h('span', { class: 'model-badges' }, pendingCheckBadge());
    this.checkLineEl = h('p', { class: 'check-line', hidden: true });
    this.el = h(
      'section',
      { class: 'model-page' },
      h(
        'header',
        { class: 'model-bar' },
        h('a', { class: 'back', href: '#/' }, '← Models'),
        h('h1', null, route.slug),
        this.badgesEl,
        this.fileSelect,
        this.checkLineEl,
      ),
      this.stage,
      h('div', { class: 'side' }, this.tabsEl, this.panel),
    );
    window.__alphabrick = { timing: this.timing };
    document.addEventListener('keydown', this.keyHandler);
    document.addEventListener('fullscreenchange', this.fsChange);
    window.addEventListener('beforeunload', this.unloadGuard);
    this.wide.addEventListener?.('change', this.wideHandler);
    this.library.site = new URL(SITE_PARTS, document.baseURI).href;
    if (route.draft) this.showDraftBar();
    void this.load();
    void this.loadBadges();
  }

  private showTitle() {
    const title = this.buildTitle ?? this.modelTitle ?? this.route.slug;
    this.el.querySelector('h1')!.textContent = title;
    document.title = `${title} · AlphaBrick`;
  }

  private checkSummary(): Promise<CheckSummary | null> {
    if (!this.check) {
      this.check = this.source.check(this.route.slug).then((j) => (j == null ? null : readCheck(j)));
      this.check.catch(() => (this.check = null));
    }
    return this.check;
  }

  /** Header badges: D7 state from build.yaml (repo models) and the check.json result. */
  private async loadBadges() {
    const [build, check] = await Promise.allSettled([this.source.build(this.route.slug), this.checkSummary()]);
    if (this.disposed) return;
    if (build.status === 'fulfilled' && build.value?.title) {
      this.buildTitle = build.value.title;
      this.showTitle();
    }
    const state = this.route.kind === 'repo' ? stateBadge(build.status === 'fulfilled' ? build.value : null) : null;
    if (check.status === 'rejected') {
      replace(this.badgesEl, state, h('span', { class: 'badge check check-unreadable', title: String(check.reason) }, 'check not loaded'));
      return;
    }
    const r = checkResult(check.value);
    if (this.draftBarEl) return replace(this.badgesEl, state, h('span', { class: 'badge draft-badge' }, 'shared draft'));
    replace(this.badgesEl, state, checkBadge(r));
    const line = blockingLine(r);
    if (line && !this.el.classList.contains('empty')) {
      replace(this.checkLineEl, h('button', { class: 'link', title: 'Open the Check tab', onclick: () => this.go({ tab: 'check', step: undefined }) }, line));
      this.checkLineEl.hidden = false;
    }
  }

  private async load() {
    try {
      const t = this.timing;
      if (this.route.draft ? await this.loadDraft() : await this.autoDraft()) {
        if (this.disposed) return;
      } else {
        if (this.disposed) return;
        const result = await this.source.packed(this.route.slug);
        t.fetch = performance.now() - t.start;
        if (this.disposed) return;
        if (result.kind === 'none') {
          this.showNoModel(result.build);
          return;
        }
        const { text, file } = result;
        t.bytes = text.length;
        this.packedFile = file;
        if (this.route.kind === 'demo') this.library.enabled = true; // its parts, when the site has no packed copy
        this.model = await loadModel(text, file, { library: this.library });
      }
      if (!this.model) return;
      t.parse = performance.now() - t.start - t.fetch!;
      if (this.disposed) return;
      this.modelTitle = this.model.files[0]?.title;
      this.showTitle();
      this.drawFileSelect();
      this.view = new View3D(this.stage);
      this.view.applyRender(this.renderSettings);
      this.renderBtn.hidden = false;
      this.fsBtn.hidden = false;
      this.view.onPick = (p, add) => this.onPick(p, add);
      this.view.onGrab = (x, y, touch) => this.grab(x, y, touch);
      this.view.onTheme = () => this.refreshScenes(); // faded parts blend toward the (new) background
      const m0 = performance.now();
      const scene = this.sceneFor(this.fileName());
      t.meshes = performance.now() - m0;
      t.parts = scene.parts.length;
      t.distinctParts = new Set(scene.parts.map((p) => p.part)).size;
      t.triangles = scene.triangles;
      this.render();
      const f0 = performance.now();
      this.view.renderNow();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      t.firstFrame = performance.now() - f0;
      t.total = performance.now() - t.start;
      this.overlay.remove();
      this.renderPanel();
      this.startDraft();
    } catch (err) {
      if (this.disposed) return;
      window.__alphabrick = { timing: this.timing, error: String(err) };
      this.overlay.replaceChildren(errorBox(err, this.errorActions(err)));
      this.overlay.classList.add('failed');
      if (this.draftBarEl) this.draftBarEl.hidden = true;
      this.renderPanel();
    }
  }

  private drawFileSelect() {
    const files = this.model!.files;
    this.fileSelect.replaceChildren(...files.map((f) => h('option', { value: f.isMain ? '' : f.name }, f.isMain ? `Whole build` : `Submodel: ${f.title}`)));
    this.fileSelect.value = this.route.file ?? '';
    this.fileSelect.hidden = files.length < 2;
  }

  /** A model folder with build.yaml but no model.mpd yet (e.g. a draft awaiting photos). */
  private showNoModel(build: BuildInfo) {
    let photosEl!: HTMLElement;
    const title = build.title ?? this.route.slug;
    this.el.querySelector('h1')!.textContent = title;
    document.title = `${title} · AlphaBrick`;
    this.el.classList.add('empty');
    this.checkLineEl.hidden = true;
    document.body.classList.remove('on-model'); // let a long notes page scroll on desktop
    this.stage.remove();
    this.el.querySelector('.side')?.remove();
    this.el.append(
      h(
        'div',
        { class: 'no-model card' },
        h('h2', null, title),
        h('p', { class: 'no-model-label' }, h('strong', null, 'No model yet.'), ` models/${this.route.slug}/ has a build.yaml but no model.mpd.`),
        build.notes ? h('div', { class: 'notes' }, h('h3', null, 'Notes'), ...build.notes.split('\n').map((para) => h('p', null, para))) : null,
        this.route.kind === 'repo' ? draftCard({ href: routeHash({ ...this.route, tab: 'view', draft: true }), blocked: build.locked ? 'This model is locked.' : null, empty: true }) : null,
        (photosEl = h('div', { class: 'photos' })),
      ),
    );
    void this.panelPhotos(photosEl, true);
    window.__alphabrick = { timing: this.timing, empty: true };
  }

  private errorActions(err: unknown) {
    if (err instanceof GitHubError && ['unauthorized', 'forbidden', 'not-found', 'no-token'].includes(err.kind))
      return [h('a', { class: 'button', href: '#/settings' }, 'Open settings')];
    return [h('button', { onclick: () => location.reload() }, 'Retry')];
  }

  private fileName(): string {
    return this.route.file && this.model?.files.some((f) => f.name === this.route.file) ? this.route.file : this.model!.doc.main;
  }

  private sceneFor(file: string): ModelScene {
    let s = this.scenes.get(file);
    if (!s) {
      this.scenes.set(file, (s = new ModelScene(this.model!, this.model!.flatten(file))));
      this.configureScene(s);
    }
    return s;
  }

  // ---- 3D view settings -----------------------------------------------------

  /** Render settings that belong to a scene: edges, colors, fade, see-through, shading. */
  private configureScene(s: ModelScene) {
    const r = this.renderSettings;
    s.opts = { edges: effectiveEdges(r, s.triangles), colorBy: r.colorBy, fadeStrength: r.fade, fadeTo: backgroundFor(r.background, currentTheme()).fadeTo };
    s.setTransOpacity(r.transOpacity);
    s.setFlat(!r.smooth);
  }

  /** Re-configure every scene and redraw (after a settings or theme change). */
  private refreshScenes() {
    for (const s of this.scenes.values()) this.configureScene(s);
    if (this.diffScene) this.configureScene(this.diffScene);
    this.diffApply?.();
    this.render();
  }

  private setRenderSettings(next: RenderSettings) {
    this.renderSettings = next;
    saveRender(next);
    this.view?.applyRender(next);
    this.refreshScenes();
  }

  private toggleRenderPanel(open = !this.renderPanelEl) {
    if (open) this.closeTool();
    this.renderPanelEl?.el.remove();
    this.renderPanelEl = null;
    if (open) {
      this.renderPanelEl = renderPanel({
        get: () => this.renderSettings,
        set: (next) => this.setRenderSettings(next),
        legend: () => (this.current ? this.current.submodelLegend() : null),
        close: () => this.toggleRenderPanel(false),
      });
      // desktop: over the view's corner. Phone: under the view, which stays pinned (rp-open) while the settings scroll.
      if (this.wide.matches) {
        this.stage.append(this.renderPanelEl.el);
        this.view?.setInsetRight(this.renderPanelEl.el.offsetWidth + 16);
      } else {
        this.renderPanelEl.el.classList.add('inline');
        this.stage.after(this.renderPanelEl.el);
      }
    }
    if (!open || !this.wide.matches) this.view?.setInsetRight(0);
    this.el.classList.toggle('rp-open', open && !this.wide.matches);
    this.renderBtn.setAttribute('aria-expanded', String(open));
  }

  /** Navigate within the page, keeping history clean for step changes. */
  go(patch: Partial<ModelRoute>, replace = false) {
    const r = { ...this.route, ...patch };
    const hash = routeHash(r);
    if (replace) {
      history.replaceState(history.state, '', hash);
      this.update(r);
    } else location.hash = hash;
  }

  /** Called by the router when only the tab, file or step changed. */
  update(route: ModelRoute) {
    const fileChanged = route.file !== this.route.file;
    const tabChanged = route.tab !== this.route.tab;
    this.route = route;
    if (!this.model || !this.view) {
      this.renderPanel();
      return;
    }
    if (fileChanged || tabChanged) {
      this.picked = null;
      this.also.clear();
      this.selecting = false;
      this.nameForm = null;
      this.highlight = null;
      this.issueIds = null;
      this.infoCard.hidden = true;
    }
    this.render(fileChanged || (tabChanged && (route.tab === 'diff' || this.current === this.diffScene)));
    this.renderPanel();
  }

  /** Show the right scene with the right instance states. */
  private render(refit = false) {
    if (!this.model || !this.view) return;
    if (this.route.tab === 'diff' && this.diffScene) {
      if (this.current !== this.diffScene) {
        this.current = this.diffScene;
        this.view.setModel(this.diffScene, true);
      }
      this.view.requestRender();
      return;
    }
    const file = this.fileName();
    const scene = this.sceneFor(file);
    if (this.current !== scene) {
      this.current = scene;
      this.view.setModel(scene, true);
      this.renderPanelEl?.redraw(); // submodel legend of the newly shown file
    } else if (refit) this.view.fit();
    scene.apply(this.stateFn());
    this.view.requestRender();
    this.drawInside();
  }

  private drawInside() {
    const file = this.fileName();
    const inside = !!this.draft && this.route.tab === 'view' && file !== this.model!.doc.main;
    this.insideEl.hidden = !inside;
    if (!inside) return;
    const uses = usesOf(this.model!.doc, file);
    replace(
      this.insideEl,
      h('div', { class: 'name' }, `Inside ${this.model!.files.find((f) => f.name === file)?.title ?? file}`),
      h('div', { class: 'muted' }, uses > 1 ? `Used ${times(uses)}. A change here shows in ${uses === 2 ? 'both' : 'all of them'}.` : 'Only its own parts show here.'),
      h('div', { class: 'part-tools' }, h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onclick: () => this.go({ file: undefined, step: undefined }) }, '← Back to whole build'))),
    );
  }

  private stateFn(): (p: PartInstance) => InstanceState {
    const view = this.baseState();
    const lifted = this.dragging ? this.selectedLines() : null;
    // a dragged part is drawn where it would land; where it was shows see-through
    const base = lifted ? (p: PartInstance) => (lifted.has(p.topLine) ? { visible: true, ghost: true } : { ...view(p), fade: 0 }) : view;
    if (!this.draft || this.route.tab === 'steps' || this.issueIds) return base;
    // a part someone else just changed glows for a moment; colliding parts for as long as they collide
    const [red, green] = [this.lineKeys(this.collided), this.lineKeys(this.flash)];
    if (!red.size && !green.size) return base;
    const shown = this.fileName();
    return (p) => {
      const k = `${p.file}|${p.line}`;
      const pulse = green.has(k) || green.has(`${shown}|${p.topLine}`) ? 'new' : red.has(k) ? 'clash' : null;
      return pulse ? { ...base(p), fade: 0, pulse } : base(p);
    };
  }

  private baseState(): (p: PartInstance) => InstanceState {
    const tab = this.route.tab;
    if (tab === 'steps') {
      const step = this.stepIndex();
      if (this.picked && this.draft) {
        const own = this.selectedLines();
        return (p) => (p.step > step ? { visible: false } : { visible: true, fade: own.has(p.topLine) ? 0 : 0.7 });
      }
      return (p) => (p.step > step ? { visible: false } : { visible: true, fade: p.step < step ? FADE : 0 });
    }
    if (this.issueIds) {
      const sel = this.issueIds;
      return (p) => (sel.has(p.id) ? { visible: true, pulse: 'clash' } : { visible: true, fade: 0.85 });
    }
    if (this.highlight) {
      const hl = this.highlight;
      const m = this.model!;
      return (p) => ({ visible: true, fade: hl.has(`${m.canonical(p.part)}|${p.color}`) ? 0 : 0.8 });
    }
    if (this.picked) {
      const id = this.picked.id;
      const fade = this.palette ? 0.35 : 0.7;
      if (this.draft) {
        const own = this.selectedLines();
        return (p) => ({ visible: true, fade: own.has(p.topLine) ? 0 : fade });
      }
      const also = this.lineKeys(this.also);
      return (p) => ({ visible: true, fade: p.id === id || also.has(`${p.file}|${p.line}`) ? 0 : fade });
    }
    return () => ({ visible: true });
  }

  private stepCount(): number {
    const name = this.fileName();
    // an empty last step that was just added; the file's own closing 0 STEP is not one
    if (this.draft && this.openStep === name) return writtenSteps(this.model!.doc.files.get(name)!);
    const f = this.model!.files.find((x) => x.name === name);
    return Math.max(1, f?.stepCount ?? 1);
  }

  private stepIndex(): number {
    const n = this.stepCount();
    const s = this.route.step ?? n - 1;
    return Math.min(Math.max(0, s), n - 1);
  }

  private onPick(p: PartInstance | null, add = false) {
    if (this.route.tab === 'diff' || !this.model) return;
    if (this.connecting) {
      if (p) void this.connectTo(p);
      return;
    }
    if (this.matching) {
      if (p) this.matching.onSource(p);
      return;
    }
    if (this.canSelect() && (this.selecting || add)) {
      if (!p || !this.toggle(p)) return;
    } else {
      this.also.clear();
      this.selecting = false;
      this.picked = p;
    }
    this.highlight = null;
    this.cardNote = '';
    this.nameForm = null;
    if (this.palette) {
      this.infoCard.hidden = true;
      this.addPoint = p ? (this.current?.lastPoint ?? null) : null;
      this.palette.setStatus('');
      this.drawPaletteTarget();
      this.drawTools();
    } else this.drawCard();
    if (this.route.tab !== 'steps' || this.draft) this.render();
  }

  /** What the last Other spot or Undo on the card did. */
  private cardNote = '';
  /** The card's name field, while it asks for one. */
  private nameForm: HTMLElement | null = null;

  /** The picked part's card, or none. */
  private drawCard() {
    this.infoCard.hidden = !this.picked;
    if (!this.picked) {
      this.nameForm = null;
      return;
    }
    this.fillCard(this.picked);
    this.placeCard();
  }

  /** On a phone the card is as wide as the view: put it at the top when it would lie on the part, which must stay in reach to drag. */
  private placeCard() {
    this.infoCard.classList.remove('up');
    if (!this.canSelect() || !this.view || this.wide.matches) return;
    const at = this.selectedParts().map((p) => this.view!.screenOf(boxCentre(worldBox(p.matrix, partGeometry(this.model!, p.part)))));
    const covered = () => {
      const box = this.infoCard.getBoundingClientRect();
      // how deep each part's middle lies under the card, with a little room round it
      return at.reduce((t, [x, y]) => t + (x > box.left && x < box.right ? Math.max(0, Math.min(y - box.top, box.bottom - y) + 12) : 0), 0);
    };
    const below = covered();
    if (!below) return;
    this.infoCard.classList.add('up');
    if (covered() >= below) this.infoCard.classList.remove('up');
  }

  private fillCard(p: PartInstance) {
    const m = this.model!;
    if (this.nameForm) {
      // a change from Claude redraws the card: what is being typed stays
      if (!this.infoCard.contains(this.nameForm)) replace(this.infoCard, this.nameForm);
      return;
    }
    const c = m.colors.get(p.color);
    const close = h('button', { class: 'close', 'aria-label': 'Close', onclick: () => this.deselect() }, icon('close'));
    const note = this.cardNote ? h('div', { class: 'card-note', 'aria-live': 'polite' }, this.cardNote) : null;
    if (this.selecting || this.also.size) {
      const n = this.also.size + 1;
      replace(
        this.infoCard,
        close,
        h('div', { class: 'name' }, `${n} ${this.selectedRefs().some((r) => this.isSub(r)) ? 'piece' : 'part'}${n === 1 ? '' : 's'} selected`),
        h('div', { class: 'muted' }, this.selecting ? 'Tap parts to add them or take them out.' : 'Drag one to move them all.'),
        note,
        this.groupTools(),
      );
      return;
    }
    const unit = this.unitOf(p);
    if (unit && this.isSub(unit)) {
      const n = m.flatten(unit.file).length;
      const uses = usesOf(m.doc, unit.file);
      replace(
        this.infoCard,
        close,
        h('div', { class: 'name' }, this.unitName(unit)),
        h('div', { class: 'muted' }, `Submodel · ${n} part${n === 1 ? '' : 's'} · used ${times(uses)}`),
        this.canSelect() && !note ? h('div', { class: 'muted' }, 'Drag it to move it.') : null,
        note,
        this.subTools(p, unit),
      );
      return;
    }
    replace(
      this.infoCard,
      close,
      h('div', { class: 'name' }, m.partName(p.part)),
      h('div', null, swatch(c.value), ` ${c.name} · ${p.part.replace(/\.dat$/, '')}`),
      this.canSelect() ? null : h('div', { class: 'muted' }, `Step ${p.step + 1} · ${p.file}:${p.line}${p.origin === 'missing' ? ' · geometry missing' : ''}`),
      this.canSelect() && !note ? h('div', { class: 'muted' }, 'Drag it to move it.') : null,
      note,
      this.unitOf(p) ? this.partTools(p) : null,
    );
  }

  /** The buttons for a part, the same on its card, in Add part and in Connect. */
  private partTools(p: PartInstance): HTMLElement {
    const unit = this.unitOf(p);
    if (unit && this.isSub(unit)) return this.subTools(p, unit);
    return h(
      'div',
      { class: 'part-tools' },
      this.stepRow(),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onclick: () => void this.otherSpot() }, 'Other spot'), this.draft && !this.connecting ? this.copyButton() : null, this.undoButtons()),
      h(
        'div',
        { class: 'actions' },
        tool('rotate', 'Rotate', 'Rotate', () => this.openRotate(p)),
        this.connecting ? null : tool('connect', 'Connect', 'Connect', () => this.openConnect(p)),
        tool('color', 'Color', 'Color', () => void this.openColor(p), this.model!.colors.get(p.color).value),
        tool('alternates', 'Alternates', 'Swap', () => void this.openPicker(p)),
        this.canSelect() ? this.selectButton() : null,
        tool('delete', 'Delete', 'Delete', () => this.deletePart(p), undefined, 'danger'),
      ),
    );
  }

  /** The buttons for a placed submodel, which is one piece here: its parts are changed inside it. */
  private subTools(p: PartInstance, ref: RefLine): HTMLElement {
    const small = (label: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `small ${cls}`.trim(), onclick }, label);
    return h(
      'div',
      { class: 'part-tools' },
      this.stepRow(),
      h(
        'div',
        { class: 'actions' },
        this.toolEl ? (this.connecting ? small('Other spot', () => void this.otherSpot()) : null) : small('Open', () => this.go({ file: ref.file, step: undefined }), 'primary'),
        this.toolEl ? null : small('Rename', () => this.askName('Rename the submodel', this.unitName(ref), 'Rename', (name) => this.takeText((t) => renameSubmodel(t, ref.file, name), { keep: true, said: 'Renamed.' }))),
        this.undoButtons(),
      ),
      h(
        'div',
        { class: 'actions' },
        tool('rotate', 'Rotate', 'Rotate', () => this.openRotate(p)),
        this.connecting ? null : tool('connect', 'Connect', 'Connect', () => this.openConnect(p)),
        this.connecting ? null : this.copyButton(),
        this.toolEl ? null : small('Ungroup', () => this.takeText((t) => ungroup(t, this.fileName(), ref.line), { said: 'Ungrouped: these are loose parts again.' })),
        tool('delete', 'Delete', 'Delete', () => this.deletePart(p), undefined, 'danger'),
      ),
    );
  }

  /** Which step the selection is in, with buttons to move it to another. */
  private stepRow(): HTMLElement | null {
    if (!this.canSelect()) return null;
    const refs = this.selectedRefs();
    if (!refs.length) return null;
    const n = this.stepCount();
    const [lo, hi] = [Math.min(...refs.map((r) => r.step)), Math.max(...refs.map((r) => r.step))];
    const to = (k: number | 'new') => () => this.toStep(k);
    // from several steps, the arrows bring them together in the first or the last of those
    const [down, up] = lo === hi ? [lo - 1, hi + 1] : [lo, hi];
    return h(
      'div',
      { class: 'step-row' },
      h('strong', null, 'Step'),
      h('button', { type: 'button', class: 'small step-to', disabled: down < 0, 'aria-label': down < 0 ? 'Already in the first step' : `Move to step ${down + 1}`, onclick: to(down) }, '‹'),
      h('span', { class: 'step-at' }, h('strong', null, lo === hi ? lo + 1 : `${lo + 1} to ${hi + 1}`), ` of ${n}`),
      h('button', { type: 'button', class: 'small step-to', disabled: up >= n, 'aria-label': up >= n ? 'Already in the last step' : `Move to step ${up + 1}`, onclick: to(up) }, '›'),
      h('button', { type: 'button', class: 'small', onclick: to('new') }, 'New step'),
    );
  }

  private toStep(k: number | 'new') {
    const refs = this.selectedRefs();
    const alone = k === 'new' && refs.every((r) => r.step === refs[0].step) && this.model!.doc.files.get(this.fileName())!.refs.filter((r) => r.step === refs[0].step).length === refs.length;
    if (alone) return this.say(refs.length === 1 ? 'It already has a step to itself.' : 'They already have a step to themselves.');
    const e = this.takeText((t) => moveToStep(t, this.fileName(), refs.map((r) => r.line), k));
    if (!e) return;
    this.showStep(e.step);
    this.say(`Now in step ${e.step + 1} of ${this.stepCount()}.`);
  }

  /** On the Steps tab, go to this step without closing the card. */
  private showStep(step: number) {
    if (this.route.tab === 'steps' && this.route.step !== step) this.go({ step }, true);
  }

  /** The card asks for a name, in place of its buttons. */
  private askName(title: string, value: string, action: string, yes: (name: string) => void) {
    const input = h('input', { type: 'text', id: 'submodel-name', value, maxlength: '60', autocomplete: 'off' });
    const over = () => {
      this.nameForm = null;
      this.drawCard();
    };
    this.nameForm = h(
      'form',
      {
        class: 'form name-form',
        onsubmit: (e: Event) => {
          e.preventDefault();
          const name = input.value.trim();
          if (!name) return input.focus();
          this.nameForm = null;
          yes(name);
          this.drawCard();
        },
        onkeydown: (e: KeyboardEvent) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          over();
        },
      },
      h('div', { class: 'name' }, title),
      h('label', { for: 'submodel-name' }, 'Name'),
      input,
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'primary' }, action), h('button', { type: 'button', onclick: over }, 'Cancel')),
    );
    this.drawCard();
    input.focus();
    input.select();
  }

  private askSubmodel() {
    const n = this.selectedRefs().length;
    this.askName(`New submodel from ${n} ${this.selectedRefs().some((r) => this.isSub(r)) ? 'pieces' : 'parts'}`, freeTitle(this.model!.doc), 'Make submodel', (name) => {
      this.selecting = false;
      this.takeText((t) => makeSubmodel(t, this.fileName(), this.selectedRefs().map((r) => r.line), name), { said: 'One piece now. Drag it to move it.' });
    });
  }

  /** One undoable text change; `keep`: leave the selection as it is. Null when it could not be done. */
  private takeText(change: (text: string) => TextEdit, o: { keep?: boolean; said?: string } = {}): TextEdit | null {
    this.spots = null;
    try {
      const e = change(this.draftText);
      if (e.text !== this.draftText) this.takeEdit(e.text, e.lines, o.keep || !e.pick.length ? undefined : e.pick);
      if (o.said) this.say(o.said);
      return e;
    } catch (err) {
      this.say((err as Error).message);
      return null;
    }
  }

  /** The buttons for several parts at once. */
  private groupTools(): HTMLElement {
    const p = this.picked!;
    const refs = this.selectedRefs();
    return h(
      'div',
      { class: 'part-tools' },
      refs.length > 1 ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary make-sub', onclick: () => this.askSubmodel() }, icon('submodel'), 'Make submodel')) : null,
      this.stepRow(),
      h('div', { class: 'actions' }, this.copyButton(), this.undoButtons()),
      h(
        'div',
        { class: 'actions' },
        refs.some((r) => this.isSub(r)) ? null : tool('color', 'Color', 'Color', () => void this.openColor(p, this.selectedRefs()), this.model!.colors.get(p.color).value),
        this.selectButton(),
        tool('delete', 'Delete', 'Delete', () => this.deleteSelected(), undefined, 'danger'),
      ),
    );
  }

  private copyButton() {
    return h('button', { type: 'button', class: 'small', 'data-tool': 'copy', onclick: () => void this.copyParts(this.selectedRefs()) }, 'Copy');
  }

  private selectButton() {
    const b = tool('select', 'Select more parts', 'Select', () => {
      this.selecting = !this.selecting;
      this.cardNote = '';
      this.drawCard();
    });
    b.setAttribute('aria-pressed', String(this.selecting));
    return b;
  }

  private undoButtons() {
    if (!this.draft) return [h('button', { type: 'button', class: 'small', disabled: !this.undoStack.length, onclick: () => this.userUndo() }, 'Undo')];
    const undo = tool('undo', 'Undo', 'Undo', () => this.userUndo());
    const redo = tool('redo', 'Redo', 'Redo', () => this.redo());
    undo.disabled = !this.undoStack.length;
    redo.disabled = !this.redoStack.length;
    return [undo, redo];
  }

  /** The person asked for Undo, so Redo can bring the step back. (Tools also call undo() to take back their own previews.) */
  private userUndo() {
    const step = this.undoStack.at(-1);
    if (!step) return;
    this.undo();
    if ('before' in step) this.redoStack.push(step);
    this.drawTools();
    this.drawDraftBar();
    this.say(this.picked ? 'Undone.' : 'Taken back.');
  }

  /** Do the last undone step again, on top of what Claude changed since. */
  private redo() {
    const step = this.redoStack.pop();
    if (!step || !this.model || !this.draft) return;
    this.spots = null;
    this.undoStack.push(step);
    const text = mergeModels(step.before, step.after, this.draft.text, 'mine').text;
    const { added } = partChanges(this.draftText, text);
    this.showText(text, undefined, added.length === 1 ? added[0].line : undefined);
    this.draft.edit(this.draftText);
    this.say('Done again.');
  }

  /** Redraw the picked part's buttons where they are shown now. */
  private drawTools() {
    const p = this.picked;
    if (this.palette) replace(this.palette.tools, p && this.unitOf(p) ? this.partTools(p) : this.undoStack.length || this.redoStack.length ? h('div', { class: 'actions' }, this.undoButtons()) : null);
    else if (this.connecting) replace(this.connectButtons!, p ? this.partTools(p) : null);
    else if (!this.infoCard.hidden) this.drawCard();
  }

  /** Say what a part button did, next to the buttons. */
  private say(text: string) {
    if (this.palette) this.palette.setStatus(text);
    else if (this.connecting) replace(this.connectStatus!, text);
    else {
      this.cardNote = text;
      if (!this.infoCard.hidden) this.drawCard();
    }
  }

  private onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && this.dragging) {
      this.view?.cancelDrag();
      return;
    }
    if (e.key === 'Escape' && this.matching) {
      this.matching.cancel();
      return;
    }
    if (e.key === 'Escape' && this.toolEl) {
      this.doneTool();
      return;
    }
    if (e.key === 'Escape' && (this.selecting || this.also.size)) {
      this.deselect();
      return;
    }
    if (e.key === 'Escape' && this.renderPanelEl) {
      this.toggleRenderPanel(false);
      return;
    }
    if (e.key === 'Escape' && this.fullscreen) {
      this.setFullscreen(false);
      return;
    }
    if (this.draft && this.editKey(e)) return e.preventDefault();
    if (this.route.tab !== 'steps' || !this.model || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') this.go({ step: Math.min(this.stepIndex() + 1, this.stepCount() - 1) }, true);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') this.go({ step: Math.max(this.stepIndex() - 1, 0) }, true);
    else return;
    e.preventDefault();
  }

  /** Editing keys in a shared draft; true when the key did something. */
  private editKey(e: KeyboardEvent): boolean {
    if ((e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]') || this.connecting || this.matching || this.dragging) return false;
    const key = e.key.toLowerCase();
    const some = !!this.picked && this.canSelect();
    if (key === 'delete' || key === 'backspace') {
      if (!some) return false;
      this.deleteSelected();
      return true;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
    if (key === 'c' && some && !getSelection()?.toString()) {
      this.clip = this.selectedRefs();
      this.say(`Copied ${this.clip.length === 1 ? 'the part' : `${this.clip.length} parts`}. Ctrl+V puts a copy in the model.`);
      return true;
    }
    if (key === 'v' && this.clip.some((r) => this.textRefs.has(r))) {
      void this.copyParts(this.clip);
      return true;
    }
    if (key === 'd' && some) {
      void this.copyParts(this.selectedRefs());
      return true;
    }
    if (key === 'z' && !e.shiftKey) this.userUndo();
    else if (key === 'y' || (key === 'z' && e.shiftKey)) this.redo();
    else return false;
    return true;
  }

  /**
   * Full screen: the 3D view covers the window (CSS, which works everywhere,
   * iPhone included), and the browser's own full screen hides its toolbars
   * where it allows (not iPhone Safari; a Home Screen app has none anyway).
   * The settings panel closes; on the Steps tab, step controls show over the view.
   */
  setFullscreen(on: boolean) {
    if (on === this.fullscreen) return;
    this.fullscreen = on;
    if (on && this.renderPanelEl) this.toggleRenderPanel(false);
    this.el.classList.toggle('fs', on);
    document.documentElement.classList.toggle('fs-lock', on);
    this.fsBtn.replaceChildren(icon(on ? 'exit-fullscreen' : 'fullscreen'));
    this.fsBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    this.fsBtn.title = on ? 'Exit full screen (Esc)' : 'Full screen';
    this.fsBtn.setAttribute('aria-pressed', String(on));
    if (on && document.fullscreenEnabled && !document.fullscreenElement) this.stage.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => undefined);
    if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    this.drawFsBar();
  }

  private drawFsBar() {
    const show = this.fullscreen && this.route.tab === 'steps' && !!this.model;
    this.fsBar.hidden = !show;
    if (!show) return this.fsBar.replaceChildren();
    const n = this.stepCount();
    const k = this.stepIndex();
    this.fsBar.replaceChildren(
      h('button', { type: 'button', class: 'step-btn', disabled: k === 0, 'aria-label': 'Previous step', onclick: () => this.go({ step: k - 1 }, true) }, '‹'),
      h('div', { class: 'step-label' }, h('strong', null, `Step ${k + 1}`), ` of ${n}`),
      h('button', { type: 'button', class: 'step-btn', disabled: k >= n - 1, 'aria-label': 'Next step', onclick: () => this.go({ step: k + 1 }, true) }, '›'),
    );
  }

  private renderTabs() {
    this.drawFsBar();
    this.tabsEl.replaceChildren(
      ...TABS.map((t) =>
        h('a', { href: routeHash({ ...this.route, tab: t.id, step: t.id === 'steps' ? this.route.step : undefined }), role: 'tab', class: t.id === this.route.tab ? 'active' : '', 'aria-selected': String(t.id === this.route.tab) }, t.label),
      ),
    );
    this.fileSelect.value = this.route.file ?? '';
  }

  private renderPanel() {
    this.renderTabs();
    const p = this.panel;
    // photos need no model: they show while the model loads, or if it can't
    if (this.route.tab === 'photos') {
      p.replaceChildren();
      return void this.panelPhotos(p);
    }
    if (!this.model) {
      if (p.querySelector('.photo-grid, .photos-note')) p.replaceChildren();
      return;
    }
    p.replaceChildren();
    switch (this.route.tab) {
      case 'view':
        return this.panelView(p);
      case 'steps':
        return this.panelSteps(p);
      case 'parts':
        return this.panelParts(p);
      case 'check':
        return void this.panelCheck(p);
      case 'diff':
        return void this.panelDiff(p);
    }
  }

  // ---- 3D tab -------------------------------------------------------------

  private panelView(p: HTMLElement) {
    const m = this.model!;
    const t = this.timing;
    const parts = m.flatten(this.fileName());
    const missing = [...m.missing.keys()];
    append(p, [
      this.draft ? draftHelp({ build: this.draftActionsEl, saved: routeHash({ kind: 'repo', slug: this.route.slug, tab: 'check', saved: true }), repo: this.draft.client.settings.repo, slug: this.route.slug, discard: (slot) => void this.discardDraft(slot) }) : null,
      h(
        'dl',
        { class: 'stats' },
        h('dt', null, 'Parts'),
        h('dd', null, parts.length),
        h('dt', null, 'Distinct'),
        h('dd', null, new Set(parts.map((x) => `${x.part}|${x.color}`)).size),
        h('dt', null, 'Steps'),
        h('dd', null, this.stepCount()),
        h('dt', null, 'Submodels'),
        h('dd', null, m.files.length - 1),
      ),
      this.packedFile === 'model.mpd' && this.route.kind === 'repo'
        ? h('p', { class: 'warn' }, 'No packed.mpd yet, so library parts have no geometry and show as boxes. The builds-repo Action writes packed.mpd after `brick pack`.')
        : null,
      missing.length ? h('p', { class: 'warn' }, `${missing.length} part file(s) missing from ${this.packedFile} (shown as boxes): ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`) : null,
      m.doc.issues.length ? h('details', { class: 'warn' }, h('summary', null, `${m.doc.issues.length} parse issue(s)`), h('ul', null, m.doc.issues.slice(0, 50).map((i) => h('li', null, `${i.file || '(top)'}:${i.line} ${i.message}`)))) : null,
      t.total != null
        ? h(
            'p',
            { class: 'muted timing' },
            `Opened in ${fmtMs(t.total)}: fetch ${fmtMs(t.fetch!)} (${(t.bytes! / 1024).toFixed(0)} KB) · parse ${fmtMs(t.parse!)} · meshes ${fmtMs(t.meshes!)} · first frame ${fmtMs(t.firstFrame!)}; ${t.distinctParts} part files, ${(t.triangles! / 1000).toFixed(0)}k triangles.`,
          )
        : null,
      h('div', { class: 'actions' }, h('button', { onclick: () => this.view?.fit() }, 'Fit view')),
      h('p', { class: 'hint' }, `Drag to orbit · pinch or scroll to zoom · two fingers or right-drag to pan · tap a part for its name${this.draft ? ', then drag it to move it. Shift-click selects several.' : '.'}`),
    ]);
    if (this.source instanceof RepoSource) {
      const slot = h('div');
      p.append(slot);
      void this.buildYaml().then((y) => y && slot.replaceWith(stateCard(modelState(readBuildYaml(y)), (m) => this.moveState(m))));
    }
    if (this.source instanceof RepoSource && !this.draft) {
      const slot = h('div');
      p.prepend(slot);
      void this.buildYaml().then((y) => slot.replaceWith(draftCard({ href: routeHash({ kind: 'repo', slug: this.route.slug, tab: 'view', draft: opensAsDraft(y) ? undefined : true }), blocked: draftBlocked(y), leaving: () => (this.edits.size || this.pendingLoose.size ? 'Your unsaved changes here are not carried into the shared draft. Leave them?' : null) })));
    }
  }

  /** Move the model between draft, ready and locked, then open it again as it now is. */
  private async moveState(move: Move) {
    const { client } = this.source as RepoSource;
    const slug = this.route.slug;
    if (move === 'ready') {
      const live = this.draft ? this.liveResult : null;
      if (this.draft && live?.text !== this.draftText) throw new Error('It is still being checked. Try again in a moment.');
      const bad = live ? live.collisions + live.loose + live.other : ((await this.checkSummary())?.blocking ?? null);
      if (bad == null) throw new Error('It has no check result yet.');
      if (bad) throw new Error(`Fix its ${bad} blocking problem${bad === 1 ? '' : 's'} first (Check tab).`);
      // what is marked ready is what is on screen: save the draft first
      if (this.draft) await this.draft.finish((a, b) => `${slug}: ${this.changesText(a, b) || 'edit the model'}\n\nBuilt in the shared draft (${this.draft!.branch}). Saved from the AlphaBrick app.`);
    } else if (this.edits.size || this.pendingLoose.size) throw new Error('Save or undo your changes first.');
    await moveModel(client, slug, move);
    const said = { ready: 'Marked ready. The full check runs on it now.', draft: 'Back to draft, open for building.', lock: 'Locked. Nothing can change it until you unlock it.', unlock: 'Unlocked.' }[move];
    dispatchEvent(new CustomEvent<string>(REOPEN, { detail: said }));
  }

  /** Save what can be saved before a reload; false when something here would be lost. */
  async settle(): Promise<boolean> {
    if (this.edits.size || this.pendingLoose.size) return false;
    await this.draft?.save().catch(() => {});
    return !this.draft?.dirty;
  }

  /** A message behind the build, from outside the page. */
  tell(text: string) {
    this.log.say(text);
  }

  // ---- Steps tab ----------------------------------------------------------

  private panelSteps(p: HTMLElement) {
    const m = this.model!;
    const file = this.fileName();
    const n = this.stepCount();
    const k = this.stepIndex();
    const steps = partsByStep(m.flatten(file), n);
    const slider = h('input', { type: 'range', min: '1', max: String(n), value: String(k + 1), 'aria-label': 'Step', oninput: () => this.go({ step: Number(slider.value) - 1 }, true) });
    const nav = h(
      'div',
      { class: 'step-nav' },
      h('button', { class: 'step-btn', disabled: k === 0, 'aria-label': 'Previous step', onclick: () => this.go({ step: k - 1 }, true) }, '‹'),
      h('div', { class: 'step-label' }, h('strong', null, `Step ${k + 1}`), ` of ${n}`),
      h('button', { class: 'step-btn', disabled: k >= n - 1, 'aria-label': 'Next step', onclick: () => this.go({ step: k + 1 }, true) }, '›'),
    );
    // group this step's parts: submodels placed in this step are one entry each
    const here = steps[k] ?? [];
    // submodels placed in this step: count the root file's own references
    const subs = new Map<string, number>();
    for (const r of m.doc.files.get(file)?.refs ?? []) if (r.step === k && isSubmodel(m.doc, r.file)) subs.set(r.file, (subs.get(r.file) ?? 0) + 1);
    const rows = new Map<string, { part: string; color: number; qty: number }>();
    for (const x of here) {
      if (x.path.length > 1) continue;
      const key = `${x.part}|${x.color}`;
      const r = rows.get(key);
      if (r) r.qty++;
      else rows.set(key, { part: x.part, color: x.color, qty: 1 });
    }
    const list = h('ul', { class: 'step-parts' });
    for (const [sub, qty] of subs) {
      const f = m.files.find((x) => x.name === sub);
      list.append(
        h(
          'li',
          null,
          h('span', { class: 'qty' }, `${qty}×`),
          h('span', { class: 'sub-icon' }, '▣'),
          h('span', { class: 'pname' }, `Submodel: ${f?.title ?? sub}`),
          h('button', { class: 'small', onclick: () => this.go({ file: sub, step: 0 }) }, this.draft ? 'Open' : 'Build it'),
        ),
      );
    }
    for (const r of [...rows.values()].sort((a, b) => a.part.localeCompare(b.part))) {
      const c = m.colors.get(r.color);
      list.append(h('li', null, h('span', { class: 'qty' }, `${r.qty}×`), swatch(c.value, c.name), h('span', { class: 'pname' }, m.partName(r.part), h('small', null, ` ${r.part.replace(/\.dat$/, '')} · ${c.name}`))));
    }
    if (!here.length) list.append(h('li', { class: 'muted' }, 'No parts in this step.'));
    const total = steps.slice(0, k + 1).reduce((a, s) => a + s.length, 0);
    append(p, [
      nav,
      slider,
      this.draft ? this.stepTools(k, n) : null,
      this.draft ? h('p', { class: 'muted' }, `New parts go into step ${k + 1}. Tap a part in the model to move it to another step.`) : h('p', { class: 'muted' }, `${here.length} new part(s) in this step (bright); ${total - here.length} from earlier steps (faded).`),
      list,
      h('div', { class: 'actions' }, this.draft ? this.undoButtons() : null, h('button', { onclick: () => this.view?.fit() }, 'Fit view'), file !== m.doc.main ? h('button', { onclick: () => this.go({ file: undefined, step: undefined }) }, 'Back to whole build') : null),
    ]);
  }

  /** An empty last step was added to this file here; the parser leaves such a step out. */
  private openStep: string | null = null;

  /** Buttons that change the steps themselves, in a shared draft. */
  private stepTools(k: number, n: number): HTMLElement {
    const file = this.fileName();
    const change = (edit: (text: string) => TextEdit) => () => {
      const e = this.takeText(edit);
      if (e) this.go({ step: e.step }, true);
    };
    const button = (label: string, onclick: () => void, disabled = false) => h('button', { type: 'button', disabled, onclick }, label);
    return h(
      'div',
      { class: 'step-tools' },
      h('button', { type: 'button', class: 'primary', onclick: () => void this.openPalette() }, `+ Add part to step ${k + 1}`),
      button('+ Step after this', () => {
        // a closing 0 STEP is already an empty step: show that one
        const last = k === n - 1;
        const spare = last && writtenSteps(this.model!.doc.files.get(file)!) > n;
        if (last) this.openStep = file;
        if (spare) this.go({ step: k + 1 }, true);
        else change((t) => addStep(t, file, k))();
      }),
      button(k ? `Join with step ${k}` : 'Join with last', change((t) => joinStep(t, file, k)), k === 0),
      button('Move earlier', change((t) => moveStep(t, file, k, -1)), k === 0),
      button('Move later', change((t) => moveStep(t, file, k, 1)), k >= n - 1),
    );
  }

  // ---- Parts tab ----------------------------------------------------------

  private uncheckedKey() {
    return `alphabrick.unchecked.${this.route.kind}.${this.route.slug}`;
  }

  private panelParts(p: HTMLElement) {
    const m = this.model!;
    const body = h('div', null, h('p', { class: 'muted' }, 'Loading part map…'));
    p.append(body);
    void loadPartMap().then((partMap) => {
      if (this.route.tab !== 'parts') return;
      const rows = buildPartRows(m.flatten(m.doc.main), { colors: m.colors, partName: (x) => m.partName(x), canonical: (x) => m.canonical(x), partMap });
      let unchecked = new Set<string>();
      try {
        unchecked = new Set(JSON.parse(localStorage.getItem(this.uncheckedKey()) ?? '[]') as string[]);
      } catch {
        /* ignore */
      }
      const saveChecks = () => localStorage.setItem(this.uncheckedKey(), JSON.stringify([...unchecked]));
      const selected = () => rows.filter((r) => !unchecked.has(r.key));
      const summary = h('p', { class: 'summary' });
      const updateSummary = () => {
        const sel = selected();
        summary.textContent = `${sel.length} of ${rows.length} rows checked · ${sel.reduce((a, r) => a + r.qty, 0)} of ${rows.reduce((a, r) => a + r.qty, 0)} parts`;
      };
      const boxes: HTMLInputElement[] = [];
      const tbody = h('tbody');
      for (const r of rows) {
        const cb = h('input', {
          type: 'checkbox',
          checked: !unchecked.has(r.key),
          'aria-label': `Include ${r.name} in ${r.colorName}`,
          onchange: () => {
            if (cb.checked) unchecked.delete(r.key);
            else unchecked.add(r.key);
            saveChecks();
            updateSummary();
          },
        });
        boxes.push(cb);
        const flags = [!r.partMapped ? 'ID from LDraw' : '', r.bricklinkColor == null ? 'no BrickLink color' : !r.colorMapped ? 'color from built-in table' : ''].filter(Boolean);
        tbody.append(
          h(
            'tr',
            { class: this.highlight?.has(r.key) ? 'hl' : '' },
            h('td', null, cb),
            h('td', { class: 'num' }, r.qty),
            h('td', null, swatch(r.colorValue, r.colorName)),
            h(
              'td',
              null,
              h('button', { class: 'link', title: 'Highlight in 3D', onclick: () => this.toggleHighlight(r) }, r.name),
              h('small', null, ` ${r.bricklinkId}${r.bricklinkId !== r.ldrawId ? ` (LDraw ${r.ldrawId})` : ''} · ${r.colorName}`),
              flags.length ? h('small', { class: 'flag' }, ` · ${flags.join(', ')}`) : null,
            ),
          ),
        );
      }
      const setAll = (on: boolean) => {
        unchecked = on ? new Set() : new Set(rows.map((r) => r.key));
        boxes.forEach((b) => (b.checked = on));
        saveChecks();
        updateSummary();
      };
      const condition = h('select', { 'aria-label': 'Condition' }, h('option', { value: 'X' }, 'Any condition'), h('option', { value: 'N' }, 'New'), h('option', { value: 'U' }, 'Used'));
      const note = h('p', { class: 'muted', 'aria-live': 'polite' });
      const xml = () => toBrickLinkXml(selected(), { condition: condition.value as 'N' | 'U' | 'X' });
      updateSummary();
      replace(
        body,
        summary,
        h(
          'div',
          { class: 'actions' },
          h('button', { onclick: () => setAll(true) }, 'Check all'),
          h('button', { onclick: () => setAll(false) }, 'Uncheck all'),
          condition,
        ),
        h(
          'div',
          { class: 'actions' },
          h('button', { class: 'primary', onclick: () => download(`${this.route.slug}-wanted.xml`, xml(), 'application/xml') }, 'BrickLink XML'),
          h('button', { onclick: async () => (note.textContent = (await copyText(xml())) ? 'XML copied: paste it at bricklink.com/v2/wanted/upload.page' : 'Copy failed; use the download.') }, 'Copy XML'),
          h('button', { onclick: () => download(`${this.route.slug}-parts.csv`, toCsv(selected()), 'text/csv') }, 'CSV'),
        ),
        note,
        partMap ? null : h('p', { class: 'muted' }, 'data/part-map.json is not built yet: BrickLink IDs fall back to LDraw IDs and colors to a built-in table. Check flagged rows before ordering.'),
        h('table', { class: 'parts' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Qty'), h('th', null, ''), h('th', null, 'Part'))), tbody),
      );
    });
  }

  private toggleHighlight(r: PartRow) {
    this.highlight = this.highlight?.has(r.key) ? null : new Set([r.key]);
    this.picked = null;
    if (this.route.file) {
      this.go({ file: undefined });
      return;
    }
    this.render();
    this.panel.querySelectorAll('tr.hl').forEach((x) => x.classList.remove('hl'));
    if (this.highlight) [...this.panel.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(r.name) && tr.innerHTML.includes(r.colorName))?.classList.add('hl');
  }

  // ---- Photos tab ---------------------------------------------------------

  private photoListFor(): Promise<Photo[]> {
    if (!this.photoList) {
      this.photoList = this.source.photos(this.route.slug);
      this.photoList.catch(() => (this.photoList = null));
    }
    return this.photoList;
  }

  /** Reference photos as thumbnails; tap one to enlarge. */
  private async panelPhotos(p: HTMLElement, standalone = false) {
    const loading = h('p', { class: 'muted photos-note' }, 'Loading photos…');
    p.append(loading);
    let photos: Photo[];
    try {
      photos = await this.photoListFor();
    } catch (err) {
      if (standalone || this.route.tab === 'photos') loading.replaceWith(errorBox(err, this.errorActions(err)));
      return;
    }
    // null: build.yaml could not be read, so whether the model is locked is not known
    const locked = this.route.kind === 'demo' ? false : await this.source.build(this.route.slug).then((b) => b?.locked === true, () => null);
    if (this.disposed || (!standalone && (this.route.tab !== 'photos' || !p.contains(loading)))) return;
    const add = this.addPhotosFor(photos, locked, () => {
      this.photoList = null; // saved: list refs/ again
      p.replaceChildren();
      void this.panelPhotos(p, standalone);
    });
    // which of the three views are still to come (J11a); a locked model takes no more photos
    const missing = this.route.kind === 'repo' && !locked ? missingNote(photos.map((x) => x.name)) : '';
    const missingEl = missing ? h('p', { class: 'hint photos-missing' }, missing) : null;
    if (!photos.length) {
      loading.replaceWith(
        ...[
          standalone && locked === false && this.source instanceof RepoSource ? buildWithClaude(this.source.client.settings.repo, this.route.slug, false, false) : null,
          h('p', { class: 'muted photos-note' }, this.route.kind === 'demo' ? 'The included model has no reference photos.' : `No photos in models/${this.route.slug}/refs/ yet.`),
          missingEl,
          add,
        ].filter((x): x is HTMLElement => !!x),
      );
      return;
    }
    loading.replaceWith(
      ...[
        standalone ? h('h3', null, 'Photos') : null,
        photoGrid(photos, this.route.slug, this.photos),
        h('p', { class: 'hint photos-note' }, `${photos.length} photo${photos.length === 1 ? '' : 's'} from refs/. Tap one to enlarge; tap it again for full size.`),
        missingEl,
        this.source instanceof RepoSource && locked === false ? buildWithClaude(this.source.client.settings.repo, this.route.slug, !standalone) : null,
        add,
      ].filter((x): x is HTMLElement => !!x),
    );
  }

  /** "Add photos" (J11a), or why there is none: a locked model is never changed. */
  private addPhotosFor(photos: Photo[], locked: boolean | null, done: () => void): HTMLElement | null {
    const source = this.source;
    if (!(source instanceof RepoSource) || locked == null) return null;
    if (locked) return h('p', { class: 'hint' }, 'This model is locked, so no photos can be added.');
    return addPhotosPanel({
      existing: photos.map((x) => x.name),
      save: (list, onSaved) => addPhotos(source.client, this.route.slug, list, onSaved),
      done,
    });
  }

  // ---- Check tab ----------------------------------------------------------

  private async panelCheck(p: HTMLElement) {
    const live = !!this.draft;
    p.append(h('p', { class: 'muted' }, live ? 'Checking the draft…' : 'Loading check.json…'));
    let c: CheckSummary | null;
    try {
      c = live ? (this.liveResult?.summary ?? null) : await this.checkSummary();
      if (live && !c) return this.liveError ? replace(p, h('p', { class: 'warn' }, `The draft could not be checked: ${this.liveError}`)) : undefined; // drawn again when the check is done
    } catch (err) {
      if (this.route.tab === 'check') p.replaceChildren(errorBox(err, this.errorActions(err)));
      return;
    }
    const [yaml, record] = await Promise.all([this.buildYaml(), live ? null : this.source.verdicts(this.route.slug).catch((): VerdictRecord | null => null)]);
    for (const e of yaml ? readLooseOk(yaml) : []) if (!this.looseOk.has(groupKey(e.group))) this.looseOk.set(groupKey(e.group), e.approved);
    if (this.route.tab !== 'check') return;
    const verdicts = record ? new VerdictIndex(record) : null;
    if (!c) {
      p.replaceChildren(h('p', null, 'No check.json next to this model yet. The builds-repo Action writes it after `brick check`.'));
      return;
    }
    const mark = { pass: () => icon('check'), fail: () => icon('close'), warn: () => '!', skip: () => icon('dash'), unknown: () => '?' };
    const meta = [
      c.blocking != null ? `${c.blocking} blocking` : '',
      c.warnings != null ? `${c.warnings} warning${c.warnings === 1 ? '' : 's'}` : '',
      c.checker ?? '',
      c.ms != null ? `${(c.ms / 1000).toFixed(1)} s` : '',
      c.commit ? c.commit.slice(0, 7) : '',
      c.date ?? '',
    ].filter(Boolean);
    const LIMIT = 25;
    const itemEl = (i: CheckItem) => {
      const li = h('li', { class: `sev-${i.severity}` });
      const refs = issueInstanceIds(i, this.model!.flatten(this.model!.doc.main));
      const msg = refs.length
        ? h('button', { class: 'link issue', title: 'Show these parts in 3D', 'aria-pressed': 'false', onclick: () => this.showIssue(refs, li) }, i.message)
        : h('span', null, i.message);
      replace(
        li,
        msg,
        i.where ? h('small', null, ` (${i.where})`) : null,
        i.step != null ? h('button', { class: 'small step-link', onclick: () => this.go({ tab: 'steps', file: i.model && i.model !== this.model!.doc.main ? i.model : undefined, step: i.step! - 1 }) }, `Step ${i.step}`) : null,
        verdicts ? verdictEl(verdicts.match(i), i.severity === 'error') : null,
        i.recommendation && i.group && !live ? this.looseEl(i) : null,
        // a Studio-only or unresolved part: pick an official one right here (DECISIONS J2)
        offersAlternates(i) && this.swappable(refs)
          ? h('button', { type: 'button', class: 'small alt-link', title: 'Pick an official part for these', onclick: () => void this.openIssuePicker(i, refs, li) }, 'Alternates…')
          : null,
      );
      return li;
    };
    const itemsEl = (l: CheckLevel) => {
      if (!l.items.length) return null;
      const ul = h('ul', { class: 'items' }, l.items.slice(0, LIMIT).map(itemEl));
      if (l.items.length > LIMIT) {
        const more = h('li', null, h('button', { class: 'small', onclick: () => { more.remove(); append(ul, l.items.slice(LIMIT).map(itemEl)); } }, `Show all ${l.items.length}`));
        ul.append(more);
      }
      return ul;
    };
    replace(
      p,
      h('p', { class: `check-summary ${c.ok === false ? 'fail' : c.ok ? 'pass' : ''}` }, c.ok == null ? 'Result unknown' : c.ok ? 'L1–L3 pass' : 'L1–L3 FAIL'),
      meta.length ? h('p', { class: 'muted' }, meta.join(' · ')) : null,
      h('p', { class: 'hint' }, 'Tap an issue to show its parts in 3D.'),
      live ? h('p', { class: 'hint' }, 'Checked here as you build. Steps, real-world parts and the pool are checked when you save the finished version. ', h('a', { href: routeHash({ kind: 'repo', slug: this.route.slug, tab: 'check', saved: true }) }, 'See the saved version’s check'), ', where you can approve loose groups.') : null,
      !live && c.levels.some((l) => l.items.some((i) => i.recommendation && i.group))
        ? h('p', { class: 'hint' }, 'Floating groups the checker has a view on: Approve keeps one as loose by design (saved to build.yaml loose_ok:, then reported as info); Leave keeps it as it is.')
        : null,
      record ? recordHead(record, c) : null,
      h(
        'ul',
        { class: 'levels' },
        c.levels.map((l) =>
          h(
            'li',
            { class: `level status-${l.status}` },
            h('div', { class: 'level-head' }, h('span', { class: 'level-icon' }, mark[l.status]()), h('strong', null, `${l.id} ${l.label}`), h('span', { class: 'gate' }, l.gate), h('span', { class: 'st' }, `${l.status}${l.items.length ? ` (${l.items.length})` : ''}`)),
            l.note ? h('p', { class: 'note' }, l.note) : null,
            itemsEl(l),
          ),
        ),
      ),
      verdicts ? fixedSinceEl(verdicts.fixedSince(c)) : null,
    );
  }

  /** Instance ids in the whole-build flattening for an issue's part refs. */
  private refIds(refs: CheckPartRef[]): number[] {
    const m = this.model!;
    return refInstanceIds(refs, m.flatten(m.doc.main));
  }

  /** The first of these whole-build instances placed by a model-file line (one the picker can change). */
  private swapTarget(ids: number[]): PartInstance | null {
    const m = this.model!;
    const parts = m.flatten(m.doc.main);
    const byId = new Map(parts.map((p) => [p.id, p]));
    for (const id of ids) {
      const p = byId.get(id);
      if (p && this.refOf(p)) return p;
    }
    return null;
  }

  private swappable(ids: number[]): boolean {
    return ids.length > 0 && this.swapTarget(ids) != null;
  }

  /** Alternates for a Studio-only or unresolved part, opened from its check issue, with the checker's stand-in first. */
  private async openIssuePicker(i: CheckItem, ids: number[], li: HTMLElement) {
    const p = this.swapTarget(ids);
    if (!p) return;
    if (!this.isShown(ids)) this.showIssue(ids, li);
    const index = await loadPartIndex();
    const picks: { part: string; note: string }[] = [];
    const sub = checkedAs(i.message);
    if (sub) picks.push({ part: sub, note: 'what the check used for it' });
    const bare = p.part.toLowerCase().replace(/\.dat$/, '').replace(/^bl_/, '');
    for (const b of baseCandidates(index, p.part)) if (!picks.some((x) => x.part === b)) picks.push({ part: b, note: b === bare ? 'the official LDraw number' : 'the same part without the print' });
    await this.openPicker(p, { picks, suggestFor: sub ?? picks[0]?.part ?? null });
  }

  private isShown(ids: number[]): boolean {
    return !!this.issueIds && ids.length === this.issueIds.size && ids.every((i) => this.issueIds!.has(i));
  }

  private showIssue(ids: number[], li: HTMLElement) {
    const same = this.isShown(ids);
    this.panel.querySelectorAll('button.issue[aria-pressed="true"]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    this.issueIds = same ? null : new Set(ids);
    if (!same) li.querySelector('button.issue')?.setAttribute('aria-pressed', 'true');
    this.picked = null;
    this.highlight = null;
    if (this.route.file) {
      // issue part ids refer to the whole build
      const keep = this.issueIds;
      this.go({ file: undefined }, true);
      this.issueIds = keep;
    }
    this.render();
    const scene = this.current;
    if (scene && this.issueIds) {
      const sel = this.issueIds;
      // one small part: keep some of its neighbours in view so it can be found
      const b = scene.bounds((p) => sel.has(p.id));
      if (!b.isEmpty()) b.expandByScalar(Math.max(0, 50 - b.min.distanceTo(b.max) / 2));
      this.view?.fit(b, true);
    } else this.view?.fit(undefined, true);
  }

  // ---- loose review (DECISIONS J3) ----------------------------------------------

  private leftKey() {
    return `alphabrick.loose-left.${this.route.kind}.${this.route.slug}`;
  }
  private leftGroups(): Set<string> {
    try {
      return new Set(JSON.parse(localStorage.getItem(this.leftKey()) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  }
  private setLeft(group: string, left: boolean) {
    const s = this.leftGroups();
    if (left) s.add(group);
    else s.delete(group);
    localStorage.setItem(this.leftKey(), JSON.stringify([...s]));
  }

  /** The checker's recommendation for a floating group, with Approve / Leave. Approve is an unsaved change until Save. */
  private looseEl(i: CheckItem): HTMLElement {
    const box = h('div', { class: `loose-review rec-${i.recommendation!.kind}` });
    const g = groupKey(i.group!);
    const draw = (note?: Node) => {
      const rec = i.recommendation!;
      const label = rec.kind === 'loose' ? 'Likely loose by design' : rec.kind === 'mistake' ? 'Likely a mistake' : 'Checker’s note';
      const approved = this.looseOk.get(g);
      const pending = this.pendingLoose.has(g);
      const left = approved == null && !pending && this.leftGroups().has(g);
      replace(
        box,
        h('span', { class: `badge rec rec-${rec.kind}` }, label),
        rec.reason ? h('span', { class: 'rec-reason' }, ` ${rec.reason}`) : null,
        h(
          'div',
          { class: 'actions' },
          approved != null
            ? h('span', { class: 'rec-state approved' }, `Approved as loose${approved ? ` (${approved})` : ''}.`)
            : pending
              ? [h('span', { class: 'rec-state pending' }, 'Approved, not saved yet. '), h('button', { type: 'button', class: 'small', disabled: this.saving, onclick: () => this.unapproveLoose(g) }, 'Undo')]
              : left
                ? [h('span', { class: 'rec-state left' }, 'Left as it is. '), h('button', { type: 'button', class: 'small', onclick: () => (this.setLeft(g, false), draw()) }, 'Undo')]
                : [
                    h('button', { type: 'button', class: 'small primary', disabled: this.saving, onclick: () => this.approveLoose(i, draw) }, rec.kind === 'mistake' ? 'Approve anyway' : 'Approve'),
                    h('button', { type: 'button', class: 'small', disabled: this.saving, onclick: () => (this.setLeft(g, true), draw()) }, 'Leave'),
                  ],
        ),
        note ?? null,
      );
    };
    this.looseDraws.set(g, draw);
    draw();
    return box;
  }

  /** Approve a floating group as loose: one undoable step, saved with the other changes. */
  private approveLoose(i: CheckItem, draw: (note?: Node) => void) {
    if (!(this.source instanceof RepoSource)) {
      draw(h('p', { class: 'error', role: 'alert' }, 'Changes to the included model can’t be saved.'));
      return;
    }
    const g = groupKey(i.group!);
    if (this.pendingLoose.has(g)) return;
    const date = new Date().toISOString().slice(0, 10);
    this.pendingLoose.set(g, { entry: { group: i.group!, reason: i.recommendation!.reason, approved: date }, parts: (i.refs ?? []).map((r) => r.part), where: i.refs?.[0]?.file });
    this.undoStack.push({ loose: g });
    this.setLeft(g, false);
    draw();
    this.drawSaveBar();
  }

  /** Take back one unsaved approval, wherever it is in the undo stack. */
  private unapproveLoose(g: string) {
    this.pendingLoose.delete(g);
    this.undoStack = this.undoStack.filter((s) => !('loose' in s) || s.loose !== g);
    this.looseDraws.get(g)?.();
    this.drawSaveBar();
  }

  // ---- Diff tab -----------------------------------------------------------

  private commits: Promise<CommitInfo[]> | null = null;
  private diffSel: { old: string; new: string } | null = null;
  private diffPanel: HTMLElement | null = null;

  private async panelDiff(p: HTMLElement) {
    p.append(h('p', { class: 'muted' }, 'Loading history…'));
    if (!this.commits) this.commits = this.source.commits(this.route.slug);
    let commits: CommitInfo[];
    try {
      commits = await this.commits;
    } catch (err) {
      this.commits = null;
      if (this.route.tab === 'diff') p.replaceChildren(errorBox(err, this.errorActions(err)));
      return;
    }
    if (this.route.tab !== 'diff') return;
    if (commits.length < 2) {
      p.replaceChildren(h('p', null, 'This model has only one version so far, so there is nothing to compare.'));
      return;
    }
    const label = (c: CommitInfo) => `${c.sha.length === 40 ? c.sha.slice(0, 7) + ' ' : ''}${c.message.split('\n')[0].slice(0, 70)}${c.bot ? ' (generated)' : ''}${c.date ? ` · ${c.date.slice(0, 10)}` : ''}`;
    const sel = this.diffSel ?? { new: commits[0].sha, old: (commits.slice(1).find((c) => !c.bot) ?? commits[1]).sha };
    const mk = (value: string) => h('select', null, commits.map((c) => h('option', { value: c.sha, selected: c.sha === value }, label(c))));
    const oldSel = mk(sel.old);
    const newSel = mk(sel.new);
    this.diffPanel = h('div', { class: 'diff-result' });
    const run = () => {
      this.diffSel = { old: oldSel.value, new: newSel.value };
      void this.runDiff(this.diffSel.old, this.diffSel.new);
    };
    p.replaceChildren(
      h('label', null, 'Old', oldSel),
      h('label', null, 'New', newSel),
      h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: run }, 'Compare'), h('button', { onclick: () => this.view?.fit() }, 'Fit view')),
      this.diffPanel,
    );
    if (this.diffScene && this.diffResultEl) this.diffPanel.append(this.diffResultEl);
    else run();
  }

  private diffResultEl: HTMLElement | null = null;
  private diffShowSame = true;

  private async runDiff(oldRef: string, newRef: string) {
    const out = this.diffPanel!;
    out.replaceChildren(h('p', { class: 'muted' }, 'Comparing…'));
    try {
      const [a, b] = await Promise.all([this.source.at(this.route.slug, oldRef), this.source.at(this.route.slug, newRef)]);
      const textA = a.model ?? a.packed;
      const textB = b.model ?? b.packed;
      if (textA == null || textB == null) throw new Error(`model.mpd is missing at ${textA == null ? oldRef.slice(0, 7) : newRef.slice(0, 7)}.`);
      const packedDocs = [b.packed, a.packed].filter((x): x is string => x != null).map((t) => parseLDraw(t));
      const docA = parseLDraw(textA, 'model.mpd');
      const latest = this.model ? [this.model.doc] : [];
      const la = await loadModel(textA, 'model.mpd', { fallback: [...packedDocs, ...latest] });
      const lb = await loadModel(textB, 'model.mpd', { fallback: [...packedDocs, docA, ...latest] });
      const d = diffParts(la.flatten(), lb.flatten());

      const items: { p: PartInstance; kind: DiffKind; old: boolean }[] = [];
      for (const e of d.entries) {
        if (e.b) items.push({ p: e.b, kind: e.kind, old: false });
        if (e.kind === 'removed' || e.kind === 'moved') items.push({ p: e.a!, kind: e.kind, old: true });
      }
      const parts = items.map((it, i) => ({ ...it.p, id: i }));
      const kindOf = items.map((it) => it);
      this.diffScene?.dispose();
      this.diffScene = new ModelScene(lb, parts);
      this.configureScene(this.diffScene);
      const applyStates = () =>
        this.diffScene!.apply((p) => {
          const it = kindOf[p.id];
          if (it.kind === 'same') return this.diffShowSame ? { visible: true, fade: 0.75 } : { visible: false };
          if (it.old) return { visible: true, ghost: true, tint: DIFF_COLORS[it.kind] };
          return { visible: true, tint: DIFF_COLORS[it.kind] };
        });
      applyStates();
      this.diffApply = applyStates;
      if (this.route.tab === 'diff') {
        this.current = this.diffScene;
        this.view?.setModel(this.diffScene, true);
      }

      // change list grouped by kind, part and color
      const groups = new Map<string, { kind: DiffKind; part: string; color: number; qty: number; dist: number }>();
      for (const e of d.entries) {
        if (e.kind === 'same') continue;
        const p = (e.b ?? e.a)!;
        const k = `${e.kind}|${p.part}|${p.color}`;
        const g = groups.get(k) ?? { kind: e.kind, part: p.part, color: p.color, qty: 0, dist: 0 };
        g.qty++;
        g.dist = Math.max(g.dist, e.distance ?? 0);
        groups.set(k, g);
      }
      const showSame = h('input', {
        type: 'checkbox',
        checked: this.diffShowSame,
        onchange: () => {
          this.diffShowSame = showSame.checked;
          applyStates();
          this.view?.requestRender();
        },
      });
      const legend = h(
        'ul',
        { class: 'legend' },
        (['added', 'removed', 'moved', 'recolored', 'same'] as DiffKind[]).map((k) => h('li', null, swatch('#' + DIFF_COLORS[k].toString(16).padStart(6, '0')), ` ${d.counts[k]} ${DIFF_LABELS[k]}`)),
      );
      const changes = [...groups.values()].sort((x, y) => x.kind.localeCompare(y.kind) || x.part.localeCompare(y.part));
      this.diffResultEl = h(
        'div',
        null,
        legend,
        h('label', { class: 'inline' }, showSame, ' Show unchanged parts (faded)'),
        changes.length
          ? h(
              'ul',
              { class: 'changes' },
              changes.map((g) => {
                const c = lb.colors.get(g.color);
                return h(
                  'li',
                  null,
                  h('span', { class: `kind kind-${g.kind}` }, DIFF_LABELS[g.kind]),
                  h('span', { class: 'qty' }, `${g.qty}×`),
                  swatch(c.value, c.name),
                  h('span', { class: 'pname' }, (lb.resolver.get(g.part) ? lb : la).partName(g.part), h('small', null, ` ${g.part.replace(/\.dat$/, '')} · ${c.name}${g.kind === 'moved' ? ` · up to ${(g.dist * 0.4).toFixed(1)} mm` : ''}`)),
                );
              }),
            )
          : h('p', null, 'No part-level changes between these versions.'),
        h('p', { class: 'hint' }, 'Moved parts: solid at the new place, see-through at the old place. Removed parts are see-through red.'),
      );
      out.replaceChildren(this.diffResultEl);
    } catch (err) {
      out.replaceChildren(errorBox(err, this.errorActions(err)));
    }
  }

  // ---- editing: swap, rotate, connect, delete ----------------------------------

  /** The type 1 line that placed an instance, in a model file of the shown document. */
  private refOf(p: PartInstance): RefLine | null {
    if (!this.model || !this.model.files.some((f) => f.name === p.file)) return null;
    return this.model.doc.files.get(p.file)?.refs.find((r) => r.line === p.line) ?? null;
  }

  /** The line of the shown file a tap selects: in a shared draft a placed submodel is one piece, elsewhere every part is its own. */
  private unitOf(p: PartInstance): RefLine | null {
    if (!this.draft || p.path.length < 2 || !this.model) return this.refOf(p);
    return this.model.doc.files.get(this.fileName())?.refs.find((r) => r.line === p.topLine) ?? null;
  }

  private isSub(ref: RefLine): boolean {
    return isSubmodel(this.model!.doc, ref.file);
  }

  private unitName(ref: RefLine): string {
    const f = this.isSub(ref) ? this.model!.files.find((x) => x.name === ref.file) : null;
    return f?.title ?? this.model!.partName(ref.file);
  }

  /** Every shown part of one selected line. */
  private partsOf(ref: RefLine): PartInstance[] {
    return this.current?.parts.filter((q) => (this.draft ? q.topLine === ref.line : this.refOf(q) === ref)) ?? [];
  }

  /** Lines of the shown file that are selected. */
  private selectedLines(): Set<number> {
    return new Set(this.selectedRefs().map((r) => r.line));
  }

  /** Every model-file line, with the file it is in. */
  private modelRefs(): { file: string; ref: RefLine }[] {
    const m = this.model!;
    return m.files.flatMap((f) => (m.doc.files.get(f.name)?.refs ?? []).map((ref) => ({ file: f.name, ref })));
  }

  private fileOfRef(ref: RefLine): string {
    return this.modelRefs().find((x) => x.ref === ref)!.file;
  }

  private yamlText: Promise<string | null> | null = null;
  private buildYaml(): Promise<string | null> {
    if (!this.yamlText) this.yamlText = this.source instanceof RepoSource ? this.source.buildText(this.route.slug).catch(() => null) : Promise.resolve(null);
    return this.yamlText;
  }

  /**
   * Change some lines as one undoable step. The lines' state before is kept
   * for Undo, and the first time a line changes its original state is kept
   * for Save (what model.mpd holds).
   */
  private async act(refs: RefLine[], change: () => void | Promise<unknown>) {
    const m = this.model!;
    this.spots = null;
    if (this.draft) {
      const r = await change();
      this.commitLines(refs);
      return r;
    }
    const snap = refs.map((ref) => ({ ref, part: ref.file, matrix: ref.matrix, color: ref.color, hidden: m.hidden.get(ref) ?? null }));
    for (const ref of refs) if (!this.edits.has(ref)) this.edits.set(ref, { file: this.fileOfRef(ref), part: ref.file, matrix: ref.matrix, color: ref.color });
    this.undoStack.push({ lines: snap });
    const r = await change();
    m.invalidate();
    this.afterEdit();
    return r;
  }

  /** Undo the last step. */
  private undo() {
    const step = this.undoStack.pop();
    if (!step || !this.model) return;
    this.spots = null;
    if ('before' in step) {
      // take back only this step: what Claude changed since stays
      this.showText(mergeModels(step.after, step.before, this.draft!.text, 'mine').text);
      this.draft!.edit(this.draftText);
      return;
    }
    if ('loose' in step) {
      this.pendingLoose.delete(step.loose);
      this.looseDraws.get(step.loose)?.();
      this.drawSaveBar();
      return;
    }
    for (const s of step.lines) {
      s.ref.file = s.ref.rawFile = s.part;
      s.ref.matrix = s.matrix;
      s.ref.color = s.color;
      if (s.hidden) this.model.hidden.set(s.ref, s.hidden);
      else this.model.hidden.delete(s.ref);
    }
    this.model.invalidate();
    this.afterEdit();
  }

  private undoAll() {
    while (this.undoStack.length) this.undo();
    this.edits.clear();
    this.pendingLoose.clear();
    for (const d of this.looseDraws.values()) d();
    this.closeTool();
    this.afterEdit();
  }

  /** Rebuild the scenes after lines changed, keeping the picked part and the camera. */
  private afterEdit(pickedRef?: RefLine | null) {
    const m = this.model!;
    for (const [r, e] of this.edits) if (r.file === e.part && r.color === e.color && r.matrix.every((v, i) => Math.abs(v - e.matrix[i]) < 1e-6) && !m.hidden.has(r)) this.edits.delete(r);
    for (const s of this.scenes.values()) s.dispose();
    this.scenes.clear();
    const old = this.picked;
    const scene = this.sceneFor(this.fileName());
    this.current = scene;
    this.view?.setModel(scene, false);
    if (pickedRef === undefined) this.picked = old ? (scene.parts.find((q) => q.file === old.file && q.line === old.line && (!this.draft || q.topLine === old.topLine)) ?? null) : null;
    else {
      const own = pickedRef ? this.partsOf(pickedRef) : [];
      this.picked = own.find((q) => q.part === old?.part) ?? own[0] ?? null;
    }
    if (!this.picked) this.infoCard.hidden = true;
    this.render();
    this.drawSaveBar();
    if (this.route.tab === 'parts') this.renderPanel();
    this.toolRefresh?.();
    this.drawTools();
  }

  /** Unsaved changes as line edits against model.mpd. */
  private pendingEdits(): LineEdit[] {
    const m = this.model!;
    return [...this.edits].map(([ref, e]) => ({
      target: { file: e.file, main: e.file === m.doc.main, ordinal: m.doc.files.get(e.file)!.refs.indexOf(ref), color: e.color, matrix: e.matrix, from: e.part },
      part: ref.file,
      matrix: ref.matrix,
      deleted: m.hidden.has(ref),
      color: ref.color,
    }));
  }

  // ---- the shared draft ---------------------------------------------------

  /** The shared draft being edited (route.draft): edits save by themselves, and Claude's appear here. */
  private draft: DraftSession | null = null;
  private draftBarEl: HTMLElement | null = null;
  /** Kept across redraws of the 3D tab; drawDraftBar fills it. */
  private draftActionsEl = h('div', { class: 'actions draft-actions' });
  /** The draft text the view shows. */
  private draftText = '';
  /** What the text says for every model line, to tell which ones a tool changed. */
  private textRefs = new Map<RefLine, { file: string; ordinal: number; part: string; matrix: Mat; color: number }>();
  private live: LiveCheck | null = null;
  private liveResult: LiveResult | null = null;
  private liveError: string | null = null;
  /** Lines of parts in a collision, and of parts just changed by someone else. */
  private collided = new Set<RefLine>();
  private flash = new Set<RefLine>();
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  /** Messages behind the build. */
  private log = new StageLog();
  private unask = () => {};
  private confirmTimer: ReturnType<typeof setTimeout> | undefined;
  private finishing = false;
  private visibility = () => this.draft?.setVisible(document.visibilityState !== 'hidden');

  /** A model marked draft opens ready to build on; false: show the saved version (locked, ready, imported, no model yet, or the draft can't be reached). */
  private async autoDraft(): Promise<boolean> {
    if (!(this.source instanceof RepoSource) || this.route.saved || !opensAsDraft(await this.buildYaml()) || this.disposed) return false;
    this.showDraftBar();
    void this.loadBadges();
    try {
      return await this.loadDraft(true);
    } catch (e) {
      this.draftBarEl?.remove();
      this.draftBarEl = null;
      void this.loadBadges();
      if (!(e instanceof NoModelError)) this.log.say(`The shared draft could not be opened, so this is the saved version. ${(e as Error).message}`, 2);
      return false;
    }
  }

  private showDraftBar() {
    this.draftBarEl = h('div', { class: 'draft-bar', role: 'status' }, 'Opening the shared draft…');
    this.el.querySelector('.model-bar')!.append(this.draftBarEl);
  }

  private async loadDraft(existing = false): Promise<boolean> {
    const { client } = this.source as RepoSource;
    const slug = this.route.slug;
    const [draft, packed] = await Promise.all([
      DraftSession.open({ client, slug, existing, store: localStorage, summary: (a, b) => this.changesText(a, b) }),
      client.text(`models/${slug}/packed.mpd`),
    ]);
    this.timing.fetch = performance.now() - this.timing.start;
    this.timing.bytes = draft.text.length + (packed?.length ?? 0);
    if (this.disposed) return false;
    this.library.enabled = true; // a draft can hold parts packed.mpd does not
    this.model = await loadModel(draft.text, 'model.mpd', { fallback: packed ? [parseLDraw(packed)] : [], library: this.library });
    if (this.disposed) return false;
    this.draft = draft;
    this.draftText = draft.text;
    this.readTextRefs();
    const yaml = await this.buildYaml();
    this.live = new LiveCheck({ packed, looseOk: yaml ? readLooseOk(yaml) : [] });
    this.live.onResult = (r) => this.onLive(r);
    this.live.onError = (e) => {
      this.liveError = e;
      this.drawDraftBar();
      if (this.route.tab === 'check') this.renderPanel();
    };
    return true;
  }

  private startDraft() {
    const d = this.draft;
    if (!d || this.disposed) return;
    d.hooks = { status: () => this.drawDraftBar(), prepare: (t) => this.model!.prepare(t), remote: (c) => this.onRemote(c) };
    d.start();
    this.drawDraftBar();
    this.live!.run(this.draftText);
    document.addEventListener('visibilitychange', this.visibility);
    void import('../lib/color-data.ts').then((c) => c.loadColorList()).then((l) => l.forEach((c) => {
      if (!this.colorNames.has(c.code)) this.colorNames.set(c.code, c.name);
      this.model?.colors.add(c);
    }));
  }

  private readTextRefs() {
    this.textRefs.clear();
    for (const f of this.model!.files)
      this.model!.doc.files.get(f.name)!.refs.forEach((r, ordinal) => this.textRefs.set(r, { file: f.name, ordinal, part: r.file, matrix: r.matrix, color: r.color }));
  }

  private lineKeys(refs: Set<RefLine>): Set<string> {
    return new Set([...refs].map((r) => `${this.textRefs.get(r)?.file}|${r.line}`));
  }

  private changesText(before: string, after: string): string {
    return changeSummary(partChanges(before, after), (c) => (this.model ? this.colorName(c) : `color ${c}`));
  }

  /** Show a newer draft text, keeping the picked part and any open tool on their lines. */
  private showText(text: string, lines?: Map<number, number>, pick?: number | number[]) {
    const m = this.model!;
    const picks = pick == null ? null : [pick].flat();
    const picked = this.picked ? this.unitOf(this.picked) : null;
    if (!m.setText(text, lines)) {
      // a part drawn inside the file changed: start the view again from the draft, which is saved or kept on this device
      this.draftText = text;
      void this.reloadDraft(text);
      return;
    }
    this.draftText = text;
    this.readTextRefs();
    if (this.route.file && !m.files.some((f) => f.name === this.route.file)) this.go({ file: undefined, step: undefined }, true);
    this.drawFileSelect();
    this.issueIds = null; // numbered for the old text
    if (picks) {
      this.also.clear();
      for (const r of this.textRefs.keys()) if (picks.slice(1).includes(r.line)) this.also.add(r);
    }
    for (const s of [this.collided, this.flash, this.also]) for (const r of s) if (!this.textRefs.has(r)) s.delete(r);
    if (this.connecting && !this.textRefs.has(this.connecting.ref)) this.connecting = null;
    let want = picks ? [...this.textRefs.keys()].find((r) => r.line === picks[0]) : picked;
    if (want && !this.textRefs.has(want)) this.also.delete((want = [...this.also][0]));
    this.afterEdit(want && this.textRefs.has(want) ? want : null);
    // the part an open tool was working on is gone
    if (picked && !this.picked && this.toolEl && !this.palette) this.doneTool();
    if (this.palette) this.drawPaletteTarget();
    if (this.route.tab === 'steps' || this.route.tab === 'view') this.renderPanel();
    this.live?.run(text);
  }

  private async reloadDraft(text: string): Promise<void> {
    const packed = await (this.source as RepoSource).client.text(`models/${this.route.slug}/packed.mpd`).catch(() => null);
    const m = await loadModel(text, 'model.mpd', { fallback: packed ? [parseLDraw(packed)] : [], library: this.library });
    if (this.disposed) return;
    this.closeTool();
    this.collider = null;
    this.model = m;
    this.collided.clear();
    this.flash.clear();
    this.draftText = this.draft!.text;
    if (this.draftText !== text) return this.reloadDraft(this.draftText);
    this.readTextRefs();
    this.drawFileSelect();
    this.afterEdit(null);
    this.renderPanel();
    this.live?.run(text);
  }

  // ---- several parts, dragging and copying --------------------------------------

  /** Lines selected besides the picked part's, and whether a tap adds to them. */
  private also = new Set<RefLine>();
  private selecting = false;
  private dragging = false;
  /** Claude's changes that came in during a drag, shown when it ends. */
  private held: RemoteChange[] = [];
  /** Lines copied with Ctrl+C. */
  private clip: RefLine[] = [];

  /** Can parts be selected together, dragged and copied here? In a shared draft, on the 3D and Steps tabs. */
  private canSelect(): boolean {
    return !!this.draft && (this.route.tab === 'view' || this.route.tab === 'steps') && !this.toolEl;
  }

  private selectedRefs(): RefLine[] {
    const ref = this.picked && this.unitOf(this.picked);
    return ref ? [ref, ...[...this.also].filter((r) => r !== ref)] : [];
  }

  /** The shown parts of the selected lines, the picked one first. */
  private selectedParts(): PartInstance[] {
    const own = this.selectedLines();
    const p = this.picked;
    return p && own.size ? [p, ...(this.current?.parts ?? []).filter((q) => q !== p && own.has(q.topLine))] : [];
  }

  /** Add a part to the selection or take it out; false when it can't be. */
  private toggle(p: PartInstance): boolean {
    const ref = this.unitOf(p);
    if (!ref) return false;
    const now = this.picked && this.unitOf(this.picked);
    if (now === ref) {
      const next = [...this.also][0];
      this.also.delete(next);
      this.picked = next ? (this.partsOf(next)[0] ?? null) : null;
      if (!this.picked) this.selecting = false;
    } else if (!this.also.delete(ref)) {
      if (now) this.also.add(now);
      this.picked = p;
    }
    return true;
  }

  private deselect() {
    this.selecting = false;
    this.onPick(null);
  }

  private deleteSelected() {
    const refs = this.selectedRefs();
    if (!refs.length || !this.model) return;
    this.picked = null;
    this.also.clear();
    this.selecting = false;
    void this.act(refs, () => refs.forEach((r) => this.model!.hidden.set(r, this.fileOfRef(r))));
  }

  /** A press on the selected parts starts a drag; anywhere else turns the view. */
  private grab(x: number, y: number, touch: boolean): PartDrag | null {
    const p = this.picked;
    const scene = this.current;
    const view = this.view;
    if (!p || !scene || !view || this.seeking || !['view', 'steps'].includes(this.route.tab) || !this.draft || (this.toolEl && !this.palette) || !this.unitOf(p)) return null;
    const refs = this.selectedRefs();
    const lines = this.selectedLines();
    const hit = view.pickAt(x, y);
    const own = (q: PartInstance) => lines.has(q.topLine);
    if (!hit || !own(hit)) {
      // a small part is hard to hit with a finger: near its middle is enough, unless another part is in front
      const [cx, cy] = view.screenOf(boxCentre(worldBox(p.matrix, partGeometry(this.model!, p.part))));
      if (hit || !touch || Math.hypot(cx - x, cy - y) > 24) return null;
    }
    const parts = this.selectedParts();
    return new PartDrag({
      view,
      scene,
      parts,
      along: own,
      box: (part) => partGeometry(this.model!, part),
      tools: this.loadConnect().then(({ lib, cm }) => ({ lib, cm, collider: this.collider! })),
      started: () => {
        this.dragging = true;
        this.infoCard.hidden = true;
        this.render();
      },
      dropped: (to, why) => this.dropped(refs, to, why),
    });
  }

  private dropped(refs: RefLine[], to: Drop | null, why: 'same' | 'full' | 'miss' | 'cancel') {
    this.dragging = false;
    const m = this.model!;
    const at = refs.map((r) => r.matrix);
    const held = this.held.splice(0);
    for (const c of held) this.onRemote(c);
    if (this.disposed) return;
    // Claude may have moved or removed one of them meanwhile
    const changed = held.length > 0 && refs.some((r, i) => !this.textRefs.has(r) || r.matrix !== at[i] && r.matrix.some((v, k) => Math.abs(v - at[i][k]) > 1e-6));
    if (to && !changed) {
      const by = translation(to.by);
      void this.act(refs, () => refs.forEach((r, i) => (r.matrix = tidy(mul(by, at[i])))));
    } else this.render();
    this.drawCard();
    if (this.palette) this.infoCard.hidden = true;
    const on = to?.on ? m.partName(to.on.part) : '';
    if (changed) this.say('Claude changed it while you were dragging, so it stays where Claude put it.');
    else if (to) this.say(on ? `On ${on}: ${to.links} connection${to.links === 1 ? '' : 's'}.` : 'On the ground, not attached to anything.');
    else if (why === 'full') this.say('No room there, so it went back.');
    else if (why === 'miss') this.say('Nothing there fits it the way it is turned. Try Rotate or Connect.');
  }

  /** Put a copy of these lines next to them, at the first clear place, and select it. */
  private async copyParts(refs: RefLine[]) {
    const m = this.model;
    const scene = this.current;
    if (!m || !this.draft || !scene || this.seeking) return;
    const parts = refs.flatMap((r) => this.partsOf(r));
    if (!parts.length) return;
    this.seeking = true;
    if (!this.collider) this.say('Copying…'); // the first one loads the connection data
    let by: Vec3 | null = null;
    try {
      const { lib, cm } = await this.loadConnect();
      await Promise.all([...new Set(parts.map((p) => p.part))].map((p) => cm.preload(p)));
      if (this.disposed || this.current !== scene) return;
      by = copySpot(parts, scene.parts, { box: (p) => partGeometry(m, p), points: (p) => lib.placedPoints([{ world: p.matrix, snaps: cm.snaps(p.part) }]), collider: this.collider!, joins: lib.joins });
    } catch (e) {
      return this.say(`Not copied: could not load connection data. ${(e as Error).message}`);
    } finally {
      this.seeking = false;
    }
    const t = translation(by);
    const before = this.draftText;
    const { text, lines: fresh } = addPartLines(before, this.fileName(), refs.map((r) => ({ part: r.rawFile, color: r.color, matrix: tidy(mul(t, r.matrix)) })), this.newStep());
    const added = new Set(fresh);
    const lines = new Map<number, number>();
    for (let i = 1, to = 1, n = before.split('\n').length; i <= n; i++, to++) {
      while (added.has(to)) to++;
      lines.set(i, to);
    }
    this.selecting = false;
    this.takeEdit(text, lines, fresh);
    const shown = this.selectedParts();
    if (shown.length) this.view?.reveal(boxCentre(worldBox(shown[0].matrix, partGeometry(m, shown[0].part))));
    this.say(this.palette ? 'Copied.' : 'Copied. Drag the copy where you want it.');
  }

  /** The tools changed these lines in memory: make it the draft's text, as one undoable step. */
  private commitLines(refs: RefLine[]) {
    const m = this.model!;
    const edits: LineEdit[] = refs.flatMap((ref) => {
      const t = this.textRefs.get(ref);
      if (!t) return [];
      return [{ target: { file: t.file, main: t.file === m.doc.main, ordinal: t.ordinal, color: t.color, matrix: t.matrix, from: t.part }, part: ref.file === t.part ? ref.rawFile : ref.file, matrix: ref.matrix, deleted: m.hidden.has(ref), color: ref.color }];
    });
    const real = edits.filter((e) => editKind(e) !== 'none');
    if (!real.length) {
      m.invalidate();
      return;
    }
    const before = this.draftText;
    const { text: edited, removed } = applyEdits(before, real);
    // a submodel nothing places any more goes with its last copy
    const subs = [...new Set(refs.filter((r) => m.hidden.has(r) && this.isSub(r)).map((r) => r.file))];
    const { text, lines: kept } = subs.length ? dropUnused(edited, subs) : { text: edited, lines: null };
    const lines = new Map<number, number>();
    let gone = 0;
    for (let i = 1, n = before.split('\n').length; i <= n; i++) {
      if (removed[gone] === i) gone++;
      else if (!kept) lines.set(i, i - gone);
      else if (kept.has(i - gone)) lines.set(i, kept.get(i - gone)!);
    }
    this.takeEdit(text, lines);
  }

  private takeEdit(text: string, lines?: Map<number, number>, pick?: number | number[]) {
    this.undoStack.push({ before: this.draftText, after: text });
    this.redoStack = [];
    this.showText(text, lines, pick);
    this.draft!.edit(text);
  }

  /** Someone else's edits, already merged into the draft. */
  private onRemote(c: RemoteChange) {
    if (this.dragging) return void this.held.push(c);
    this.spots = null; // the parts around may have moved
    const changes = partChanges(c.before, c.after);
    const lines = new Set([...changes.added, ...changes.changed.map((x) => x.after)].map((r) => r.line));
    this.showText(c.after);
    this.flash = new Set([...this.textRefs.keys()].filter((r) => lines.has(r.line)));
    this.render();
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.flash.clear();
      if (!this.disposed) this.render();
    }, 4000);
    const said = changeSummary(changes, (n) => this.colorName(n), 4, (part) => this.model!.partName(part));
    const text = remoteText(c, said, (part) => this.model!.partName(part));
    if (text) this.log.say(text, c.conflicts.length ? 2 : 1);
  }

  /** Something went wrong: in front of the view until it is closed, so it can't be missed. */
  private failed(what: string, e: Error) {
    const close = () => (this.saveBar.hidden = true);
    this.drawSaveBar(h('span', { class: 'error', role: 'alert' }, h('strong', null, `${what} `), e.message, ' ', h('button', { type: 'button', class: 'small', onclick: close }, 'OK')));
  }

  private onLive(r: LiveResult) {
    if (r.text !== this.draftText) return; // a newer text is on its way
    this.liveResult = r;
    this.liveError = null;
    this.collided = this.issueRefs('L2');
    this.render();
    this.drawDraftBar();
    if (this.route.tab === 'check') this.renderPanel();
  }

  /** The model lines named by a level's blocking issues. */
  private issueRefs(level: string, floating = false): Set<RefLine> {
    const keys = new Set<string>();
    for (const i of this.liveResult?.summary.levels.find((l) => l.id === level)?.items ?? [])
      if (i.severity === 'error' && (!floating || i.group)) for (const p of i.refs ?? []) keys.add(`${p.file}|${p.line}`);
    return new Set([...this.textRefs].filter(([r, t]) => keys.has(`${t.file}|${r.line}`)).map(([r]) => r));
  }

  /** Show the parts behind a count in the draft bar; again to go back. */
  private showProblems(level: string) {
    const keys = this.lineKeys(this.issueRefs(level, level === 'L3'));
    const ids = this.model!.flatten(this.model!.doc.main).filter((p) => keys.has(`${p.file}|${p.line}`)).map((p) => p.id);
    if (!ids.length || this.isShown(ids)) this.issueIds = null;
    else {
      if (this.route.file) this.go({ file: undefined }, true);
      this.issueIds = new Set(ids);
    }
    this.render();
    this.drawDraftBar();
  }

  private drawDraftBar() {
    const d = this.draft;
    if (!d || !this.draftBarEl) return;
    const status = d.status as DraftStatus;
    replace(
      this.draftBarEl,
      ...draftBar({
        status,
        live: this.liveError ? null : this.liveResult,
        checking: this.liveResult?.text !== this.draftText,
        liveError: this.liveError,
        problems: (l) => this.showProblems(l),
        openCheck: () => this.go({ tab: 'check', step: undefined }),
      }),
    );
    replace(
      this.draftActionsEl,
      ...draftActions({
        status,
        canUndo: this.undoStack.length > 0,
        canRedo: this.redoStack.length > 0,
        busy: this.finishing,
        confirming: !!this.confirmTimer,
        add: () => void this.openPalette(),
        undo: () => this.userUndo(),
        redo: () => this.redo(),
        finish: () => void this.finishDraft(),
      }),
    );
  }

  private async finishDraft() {
    const d = this.draft!;
    const slug = this.route.slug;
    const live = this.liveResult?.text === this.draftText ? this.liveResult : null;
    const bad = live ? live.collisions + live.loose + live.other : 0;
    if (!this.confirmTimer) {
      // asked on the button itself, for as long as the message behind the build is there to read
      const text = `Save this as the finished model? Tap again.${bad ? ` It has ${bad} blocking problem${bad === 1 ? '' : 's'}.` : ''}`;
      this.unask = this.log.say(text);
      this.confirmTimer = setTimeout(() => {
        this.confirmTimer = undefined;
        if (!this.disposed) this.drawDraftBar();
      }, readTime(text.length));
      return this.drawDraftBar();
    }
    clearTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
    this.unask();
    this.finishing = true;
    this.drawDraftBar();
    try {
      const r = await d.finish((a, b) => `${slug}: ${this.changesText(a, b) || 'edit the model'}\n\nBuilt in the shared draft (${d.branch}). Saved from the AlphaBrick app.`);
      this.log.say(
        !r.changed
          ? 'Nothing to save: the finished version already has all of this.'
          : `Saved as commit ${r.commit.slice(0, 7)}. The full check takes a few minutes.${r.conflicts.length ? ` ${r.conflicts.length} line${r.conflicts.length === 1 ? '' : 's'} had also changed in the saved version: the draft’s stayed.` : ''}`,
      );
    } catch (e) {
      this.failed('Not saved.', e as Error);
    } finally {
      this.finishing = false;
      this.drawDraftBar();
    }
  }

  private async discardDraft(slot: HTMLElement) {
    const text = 'Drop everything in this shared draft, yours and Claude’s, and go back to the saved version? The saved version is not changed.';
    if (!(await ask(slot, { text, yes: 'Discard it', danger: true })) || !this.draft) return;
    try {
      this.closeTool();
      await this.draft!.discard();
      this.undoStack = [];
      this.redoStack = [];
      this.log.say('The draft is back to the saved version.');
    } catch (e) {
      this.failed('Not discarded.', e as Error);
    }
  }

  // ---- parts palette --------------------------------------------------------

  private palette: Palette | null = null;
  /** Where the part to build on was tapped (model coordinates). */
  private addPoint: Vec3 | null = null;

  private async openPalette() {
    if (this.palette) return this.doneTool();
    this.also.clear();
    this.selecting = false;
    const map = await loadPartMap();
    if (!this.model || this.disposed) return;
    const m = this.model;
    const used = new Map<string, number>();
    for (const p of m.flatten()) used.set(p.part, (used.get(p.part) ?? 0) + 1);
    const palette = partPalette({
      index: loadPartIndex(),
      colors: import('../lib/color-data.ts').then((c) => c.loadColorList()),
      inModel: [...used].sort((a, b) => b[1] - a[1]).map(([p]) => canonicalName(p).replace(/\.dat$/, '')),
      rbColor: (c) => {
        const rb = map?.colors?.[String(c)]?.[0];
        return typeof rb === 'number' ? rb : null;
      },
      store: localStorage,
      add: (id, color) => this.addPart(id, color),
      close: () => this.doneTool(),
    });
    this.addPoint = null;
    this.showTool(palette.el);
    this.palette = palette;
    this.drawPaletteTarget();
    this.drawTools();
    this.render();
  }

  private drawPaletteTarget() {
    const p = this.picked;
    const m = this.model!;
    this.palette?.setTarget(p ? `Goes on: ${m.partName(p.part)} (${m.colors.get(p.color).name.toLowerCase()}). Tap another part to build there instead.` : 'Tap a part in the model to build on it. With none picked, the new part goes beside the model.');
  }

  /** Add a part on the picked one, at the spot that was tapped, or beside the model. */
  private async addPart(id: string, color: number): Promise<void> {
    const m = this.model!;
    const palette = this.palette!;
    const part = `${id}.dat`;
    await m.resolver.loadTree(part);
    if (!m.resolver.get(part)) throw new Error(`the app could not load part ${id}. Check the number and your connection.`);
    const target = this.picked;
    let list: ConnectCandidate[] = [];
    if (target) {
      const box = worldBox(target.matrix, partGeometry(m, target.part));
      const top: Vec3 = [(box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2];
      const found = await this.findSpots({ part, world: identity(), local: identity() }, target, this.addPoint ?? top, this.current!.parts);
      if (found.taken) throw new Error(`no free spot found on ${m.partName(target.part)}, every one would clash. Tap another part to build on.`);
      list = found.list;
    }
    if (this.disposed || this.palette !== palette) return;
    this.putPart(id, color, list[0]?.world ?? this.besideModel(part));
    if (list.length) {
      const ref = this.refOf(this.picked!)!;
      this.spots = { ref, on: m.partName(target!.part), list, at: 0, matrix: ref.matrix, step: null };
      this.saySpot();
    } else
      palette.setStatus(target ? `${m.partName(part)} has no point that fits there, so it is beside the model. Use Connect to join it.` : `${m.partName(part)} added beside the model.`);
  }

  // ---- Other spot ------------------------------------------------------------

  /** Free places for a part on the one it is attached to, and which it is at; null once anything else changes. */
  private spots: { ref: RefLine; on: string; list: ConnectCandidate[]; at: number; matrix: Mat; step: unknown } | null = null;
  private seeking = false;

  private async loadConnect() {
    const [lib, { connectionModel }, { makeCollider }] = await Promise.all([import('../lib/connect.ts'), import('../lib/connections.ts'), import('../lib/collide.ts')]);
    this.collider ??= makeCollider(this.model!.resolver);
    return { lib, cm: await connectionModel(this.model!.resolver) };
  }

  /**
   * Places where a part fits another without clashing, best first; the first
   * is tested against every other part, the rest as they come up. `taken`:
   * it fits, but every place would clash.
   */
  private async findSpots(moving: { part: string; world: Mat; local: Mat; tap?: Vec3 | null }, target: PartInstance, tap: Vec3, others: PartInstance[], own: PartInstance[] = []): Promise<{ list: ConnectCandidate[]; taken: boolean }> {
    const { lib, cm } = await this.loadConnect();
    await Promise.all([cm.preload(moving.part), cm.preload(target.part)]);
    // a submodel's other parts come along and need room too
    const clash = (w: Mat) => (own.length > 1 ? this.clashes(moving.world, w, own, others) : this.collider!({ part: moving.part, matrix: w }, others));
    const fits = (nearB?: number) => {
      const all = lib.connectCandidates(
        { world: moving.world, local: moving.local, snaps: cm.snaps(moving.part), tap: moving.tap, target: { world: target.matrix, snaps: cm.snaps(target.part), tap }, collides: clash },
        { nearB },
      );
      const free = this.distinct(moving.part, all.filter((c) => !c.collides), moving.world);
      const first = free.findIndex((c) => !clash(c.world));
      return { list: first < 0 ? [] : free.slice(first), taken: all.length > 0 && first < 0 };
    };
    const near = fits();
    // the places by the tap are taken: look over the whole part before giving up
    return near.taken ? fits(60) : near;
  }

  /** Would these parts hit the others once the one at `from` is at `to`? */
  private clashes(from: Mat, to: Mat, own: PartInstance[], others: PartInstance[]): boolean {
    const by = mul(to, invert(from));
    return own.some((q) => this.collider!({ part: q.part, matrix: mul(by, q.matrix) }, others));
  }

  /** The shown parts that do not belong to this line. */
  private outside(ref: RefLine): PartInstance[] {
    return this.current!.parts.filter((q) => (this.draft ? q.topLine !== ref.line : this.refOf(q) !== ref));
  }

  /** Drop places that look the same as an earlier one, such as a 2 x 2 brick turned on the spot; the part's place now counts as itself. */
  private distinct(part: string, list: ConnectCandidate[], now: Mat): ConnectCandidate[] {
    const g = partGeometry(this.model!, part);
    const centre = boxCentre({ min: g.min, max: g.max });
    const kept: { c: ConnectCandidate; at: Vec3 }[] = [];
    const known = new Map<string, boolean>();
    const same = (a: Mat, b: Mat) => {
      const rel = mul(invert(a), b);
      const key = Array.from(rel, (v) => v.toFixed(1)).join();
      let v = known.get(key);
      if (v == null) known.set(key, (v = looksSame(g, rel)));
      return v;
    };
    const near = (a: Vec3, b: Vec3) => a.every((v, k) => Math.abs(v - b[k]) < 0.6);
    const here = apply(now, ...centre);
    // the exact place it is at stands for its look-alikes
    const exact = list.find((c) => c.world.every((v, k) => Math.abs(v - now[k]) < 0.01));
    for (const c of list) {
      const at = apply(c.world, ...centre);
      if (exact && c !== exact && near(at, here) && same(now, c.world)) continue;
      if (kept.some((k) => near(k.at, at) && same(k.c.world, c.world))) continue;
      kept.push({ c, at });
    }
    return kept.map((k) => k.c);
  }

  /** The part that holds this one (the most joints; the lower one on a tie), and where. */
  private async heldBy(p: PartInstance): Promise<{ part: PartInstance; point: Vec3 } | null> {
    const { lib, cm } = await this.loadConnect();
    const near = this.touching(p);
    await Promise.all([...new Set([p.part, ...near.map((q) => q.part)])].map((part) => cm.preload(part)));
    let best: { part: PartInstance; point: Vec3; joints: number } | null = null;
    for (const q of near) {
      const v = lib.connectionPivot({ world: p.matrix, snaps: cm.snaps(p.part) }, [{ world: q.matrix, snaps: cm.snaps(q.part) }]);
      if (v?.kind !== 'joint') continue;
      if (!best || v.joints > best.joints || (v.joints === best.joints && v.point[1] > best.point[1])) best = { part: q, point: v.point, joints: v.joints };
    }
    return best;
  }

  /** Move the picked part to the next free place on the part it is attached to. */
  private async otherSpot() {
    const p = this.picked;
    const ref = p && this.unitOf(p);
    if (!p || !ref || this.seeking) return;
    const m = this.model!;
    const at = ref.matrix;
    const same = (a: Mat, b: Mat) => a.every((v, i) => Math.abs(v - b[i]) < 0.01);
    if (this.spots?.ref !== ref || !same(this.spots.matrix, at)) {
      this.seeking = true;
      this.say('Finding free spots…');
      try {
        const on = await this.heldBy(p);
        const found = on && (await this.findSpots({ part: p.part, world: p.matrix, local: at }, on.part, on.point, this.outside(ref), this.partsOf(ref)));
        if (this.disposed || !this.picked || this.unitOf(this.picked) !== ref || !same(ref.matrix, at)) return this.say('');
        if (!on || !found) return this.say(`${m.partName(p.part)} is not attached to anything. Use Connect to choose where it goes.`);
        this.spots = { ref, on: m.partName(on.part.part), list: found.list, at: found.list.findIndex((c) => same(c.world, p.matrix)), matrix: at, step: null };
      } catch (e) {
        return this.say(`Could not load connection data: ${(e as Error).message}`);
      } finally {
        this.seeking = false;
      }
    }
    await this.placeSpot(this.spots!.at + 1);
  }

  /** Move the part to its i-th place, or the next one after it that is clear. Stepping on replaces the last step, so one Undo goes back to the start. */
  private async placeSpot(i: number) {
    const s = this.spots!;
    const p = this.picked!;
    const others = this.outside(s.ref);
    const own = this.partsOf(s.ref);
    let c: ConnectCandidate | null = null;
    while (!c && s.list.length && (i %= s.list.length) !== s.at) {
      if (!this.clashes(p.matrix, s.list[i].world, own, others)) c = s.list[i];
      else {
        s.list.splice(i, 1);
        if (i < s.at) s.at--;
      }
    }
    if (!c) return this.say(`No other free spot near there on ${s.on}. Use Connect to move it somewhere else.`);
    const local = this.isSub(s.ref) ? tidy(mul(mul(c.world, invert(p.matrix)), s.ref.matrix)) : c.local;
    if (s.step && this.undoStack.at(-1) === s.step) this.undo();
    await this.act([s.ref], () => {
      s.ref.matrix = local;
    });
    s.step = this.undoStack.at(-1);
    s.at = i;
    s.matrix = s.ref.matrix;
    this.spots = s;
    this.view?.reveal(boxCentre(worldBox(c.world, partGeometry(this.model!, p.part))));
    this.saySpot();
  }

  private saySpot() {
    const s = this.spots!;
    const { links } = s.list[s.at];
    this.say(`Spot ${s.at + 1} of ${s.list.length} on ${s.on}: ${links} connection${links === 1 ? '' : 's'}.`);
  }

  /** The step new parts go in: the shown one on the Steps tab, else the last. */
  private newStep(): number | undefined {
    return this.route.tab === 'steps' ? this.stepIndex() : undefined;
  }

  private putPart(id: string, color: number, matrix: Mat) {
    const before = this.draftText;
    const { text, line } = addPartLine(before, this.fileName(), `${id}.dat`, color, matrix, this.newStep());
    const lines = new Map<number, number>();
    for (let i = 1, n = before.split('\n').length; i <= n; i++) lines.set(i, i < line ? i : i + 1);
    this.addPoint = null; // the next part goes on top of this one
    const empty = !this.textRefs.size;
    this.takeEdit(text, lines, line);
    this.view?.reveal(boxCentre(worldBox(matrix, partGeometry(this.model!, `${id}.dat`))));
    if (empty) this.view?.fit();
  }

  /** Standing on the model's ground, just past its right side, on the stud grid. */
  private besideModel(part: string): Mat {
    const m = this.model!;
    const g = partGeometry(m, part);
    const boxes = this.current!.parts.map((p) => worldBox(p.matrix, partGeometry(m, p.part)));
    const at = identity();
    if (!boxes.length) return at;
    const max = (k: number) => Math.max(...boxes.map((b) => b.max[k]));
    const min = (k: number) => Math.min(...boxes.map((b) => b.min[k]));
    at[0] = Math.ceil((max(0) - g.min[0] + 10) / 10) * 10;
    at[1] = Math.round((max(1) - g.max[1]) * 100) / 100;
    at[2] = Math.round((min(2) + max(2)) / 2 / 10) * 10;
    return at;
  }

  // ---- tool panel (Alternates, Color, Rotate, Connect, Add part): one at a time ----

  /** The palette a tool was opened from, to go back to. */
  private backTo: Palette | null = null;

  /** Close the open tool, back to the palette or the part card it was opened from. */
  private doneTool() {
    const back = this.backTo;
    this.closeTool();
    if (!back) return this.drawCard();
    this.showTool(back.el);
    this.palette = back;
    back.setStatus('');
    this.drawPaletteTarget();
    this.drawTools();
    this.render();
  }

  private showTool(el: HTMLElement) {
    const back = this.palette ?? this.backTo;
    this.closeTool();
    if (back?.el !== el) this.backTo = back;
    this.toggleRenderPanel(false);
    this.toolEl = el;
    if (this.wide.matches) {
      this.stage.append(el);
      this.view?.setInsetRight(el.offsetWidth + 16);
    } else {
      el.classList.add('inline');
      this.stage.after(el);
      this.el.classList.add('rp-open');
      // opened from far down the Check tab: bring it up under the pinned view
      // (its own margin is not a gap: counting it moved the page a little at every tool)
      const gap = el.getBoundingClientRect().top - this.stage.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(el).marginTop) || 0);
      if (Math.abs(gap) > 1) scroller()?.scrollBy?.(0, gap);
    }
    this.infoCard.hidden = true;
  }

  private closeTool() {
    this.backTo = null;
    this.rotateToken = null;
    this.rotatePivot = null;
    if (this.rotateGuide) {
      this.rotateGuide.dispose();
      this.rotateGuide = null;
      this.view?.requestRender();
    }
    this.connecting = null;
    this.matching = null;
    this.toolRefresh = null;
    this.stage.classList.remove('connecting', 'matching');
    if (!this.toolEl) return;
    this.toolEl.remove();
    this.toolEl = null;
    if (this.palette) {
      this.palette = null;
      this.render();
    }
    this.el.classList.remove('rp-open');
    this.view?.setInsetRight(0);
  }

  private toolPanel(title: string, label: string, ...body: (Node | null)[]) {
    return h(
      'div',
      { class: 'render-panel picker', role: 'dialog', 'aria-label': label },
      h('div', { class: 'rp-head' }, h('strong', null, title), h('button', { type: 'button', class: 'small', onclick: () => this.doneTool() }, 'Done')),
      ...body,
    );
  }

  private async openPicker(p: PartInstance, fromCheck?: { picks: { part: string; note: string }[]; suggestFor: string | null }) {
    const m = this.model;
    const ref0 = this.refOf(p);
    if (!m || !ref0) return;
    const same = this.modelRefs()
      .filter((x) => canonicalName(x.ref.file) === canonicalName(ref0.file) && x.ref.color === ref0.color && !m.hidden.has(x.ref))
      .map((x) => x.ref);
    const [yaml, map] = await Promise.all([this.buildYaml(), loadPartMap()]);
    const id = canonicalName(ref0.file).replace(/\.dat$/, '');
    const rb = map?.colors?.[String(p.color)]?.[0];
    const { el } = partPicker({
      part: ref0.file,
      partName: m.partName(ref0.file),
      colorName: m.colors.get(p.color).name,
      rbColor: typeof rb === 'number' ? rb : null,
      sameCount: same.length,
      picks: yaml ? readAlternates(yaml).get(id) ?? [] : [],
      fromCheck,
      index: loadPartIndex(),
      preview: (part: string, scope: SwapScope) => this.act(scope === 'all' ? same : [ref0], () => m.setPart(scope === 'all' ? same : [ref0], part)) as Promise<boolean>,
      revert: () => this.undo(),
      close: () => this.doneTool(),
    });
    this.showTool(el);
  }

  private deletePart(p: PartInstance) {
    const ref = this.unitOf(p);
    if (!ref || !this.model) return;
    this.picked = null;
    if (!this.palette) this.doneTool();
    void this.act([ref], () => void this.model!.hidden.set(ref, this.fileOfRef(ref))).then(() => this.say(this.palette ? 'Deleted.' : ''));
  }

  /** The Rotate panel's axis arrows in the 3D view, while it is open. */
  private rotateGuide: RotateGuide | null = null;
  /** Step per axis in degrees, kept while the page is open. */
  private rotateSteps: Record<RotateAxis, number> = { x: 90, y: 90, z: 90 };
  /** What the open Rotate panel turns about, in the part's own coordinates (null: its center). */
  private rotatePivot: Vec3 | null = null;
  /** Identifies the open Rotate panel, so a late pivot lookup for a closed one is dropped. */
  private rotateToken: object | null = null;

  /** Rotation pivot of a placed part, model coordinates: the found pivot, else the center of its box. */
  private pivotOf(inst: PartInstance): Vec3 {
    const g = partGeometry(this.model!, inst.part);
    return apply(inst.matrix, ...(this.rotatePivot ?? boxCentre({ min: g.min, max: g.max })));
  }

  /** Draw (or redraw, after an edit rebuilt the scene) the Rotate guide around the picked part. */
  private drawRotateGuide() {
    this.rotateGuide?.dispose();
    this.rotateGuide = null;
    const m = this.model;
    const inst = this.picked;
    const scene = this.current;
    if (!m || !inst || !scene || scene === this.diffScene) return;
    const g = partGeometry(m, inst.part);
    const box = worldBox(inst.matrix, { min: g.min, max: g.max });
    const center = this.pivotOf(inst);
    const half = Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]) / 2;
    if (!Number.isFinite(half) || !center.every(Number.isFinite)) return;
    // big enough to see when the whole model is in view
    const all = scene.bounds();
    const modelHalf = all.isEmpty() ? 0 : Math.hypot(all.max.x - all.min.x, all.max.y - all.min.y, all.max.z - all.min.z) / 2;
    const rad = (d: number) => (d * Math.PI) / 180;
    const st = this.rotateSteps;
    const guide = new RotateGuide(center, Math.max(half + 6, modelHalf * 0.15, 16), this.view?.viewDirection?.() ?? undefined, { x: rad(st.x), y: rad(st.y), z: rad(st.z) });
    scene.root.add(guide.group);
    this.rotateGuide = guide;
    this.view?.requestRender();
  }

  /** The shown parts whose boxes touch this one's. */
  private touching(inst: PartInstance): PartInstance[] {
    const m = this.model!;
    const box = (q: PartInstance) => {
      const g = partGeometry(m, q.part);
      return worldBox(q.matrix, { min: g.min, max: g.max });
    };
    const a = box(inst);
    return this.current!.parts.filter((q) => {
      if (q === inst || (this.draft && q.topLine === inst.topLine)) return false;
      const b = box(q);
      return [0, 1, 2].every((k) => b.min[k] <= a.max[k] + 2 && b.max[k] >= a.min[k] - 2);
    });
  }

  /**
   * Find where the part is held (connect.ts connectionPivot, with the parts
   * whose boxes touch it) and keep it in the part's own coordinates, so it
   * stays the same point on the part as it turns. Returns what it found, for
   * the panel.
   */
  private async findRotatePivot(inst: PartInstance, token: object): Promise<string | null> {
    const m = this.model!;
    const name = (part: string) => `${m.partName(part)} (${canonicalName(part).replace(/\.dat$/, '')})`;
    try {
      const [lib, { connectionModel }] = await Promise.all([import('../lib/connect.ts'), import('../lib/connections.ts')]);
      const cm = await connectionModel(m.resolver);
      const unit = this.unitOf(inst);
      if (unit && this.isSub(unit)) return await this.findSubPivot(inst, unit, token);
      const near = this.touching(inst);
      await Promise.all([...new Set([inst.part, ...near.map((q) => q.part)])].map((part) => cm.preload(part)));
      const piv = lib.connectionPivot({ world: inst.matrix, snaps: cm.snaps(inst.part) }, near.map((q) => ({ world: q.matrix, snaps: cm.snaps(q.part) })));
      if (this.rotateToken !== token) return null;
      if (!piv) return `No connection data for ${m.partName(inst.part)}: it turns about its center.`;
      this.rotatePivot = apply(invert(inst.matrix), ...piv.point);
      this.drawRotateGuide();
      if (piv.kind === 'points') return 'Not connected to anything: it turns about the middle of its connection points.';
      const with_ = [...new Set(piv.neighbours.map((i) => name(near[i].part)))].join(', ');
      return `Turns about ${piv.joints === 1 ? 'its joint' : `the middle of its ${piv.joints} joints`} with ${with_}.`;
    } catch (e) {
      return this.rotateToken === token ? `Could not load connection data (${(e as Error).message}): it turns about its center.` : null;
    }
  }

  /** The same for a submodel: the middle of the joints all its parts have with the rest. */
  private async findSubPivot(inst: PartInstance, unit: RefLine, token: object): Promise<string | null> {
    const { lib, cm } = await this.loadConnect();
    const pairs = this.partsOf(unit).map((q) => ({ q, near: this.touching(q) }));
    await Promise.all([...new Set(pairs.flatMap(({ q, near }) => (near.length ? [q, ...near] : [])).map((q) => q.part))].map((part) => cm.preload(part)));
    if (this.rotateToken !== token) return null;
    const held = pairs.flatMap(({ q, near }) => {
      const v = near.length ? lib.connectionPivot({ world: q.matrix, snaps: cm.snaps(q.part) }, near.map((x) => ({ world: x.matrix, snaps: cm.snaps(x.part) }))) : null;
      return v?.kind === 'joint' ? [v] : [];
    });
    const n = held.reduce((t, v) => t + v.joints, 0);
    if (!n) return 'Not connected to anything: it turns about its middle.';
    const point = [0, 1, 2].map((k) => held.reduce((t, v) => t + v.point[k] * v.joints, 0) / n) as Vec3;
    this.rotatePivot = apply(invert(inst.matrix), ...point);
    this.drawRotateGuide();
    return `Turns about ${n === 1 ? 'its joint' : `the middle of its ${n} joints`} with the rest.`;
  }

  /** Middle of the box round these parts. */
  private middleOf(parts: PartInstance[]): Vec3 {
    const boxes = parts.map((q) => worldBox(q.matrix, partGeometry(this.model!, q.part)));
    const at = (pick: (...v: number[]) => number, end: 'min' | 'max') => [0, 1, 2].map((k) => pick(...boxes.map((b) => b[end][k]))) as Vec3;
    return boxCentre({ min: at(Math.min, 'min'), max: at(Math.max, 'max') });
  }

  private openRotate(p: PartInstance) {
    const m = this.model;
    const ref = this.unitOf(p);
    if (!m || !ref) return;
    const steps = this.rotateSteps;
    const fmtStep = (v: number) => String(Math.round(v * 100) / 100);
    const pivotLine = h('p', { class: 'muted hint rot-pivot', 'aria-live': 'polite' }, 'Finding where it connects… (until then it turns about its center)');
    const status = h(
      'p',
      { class: 'muted hint' },
      'Type the step in degrees. The arrows in the view show which way + turns the part about each axis, by that step; point at a button to see its way. Rotating can leave the part unconnected: use Other spot or Connect after. It is also the one tool that can turn a part into another: parts that clash pulse.',
    );
    const doRotate = (axis: RotateAxis, sign: 1 | -1) => {
      const inst = this.picked;
      if (!inst) return;
      const pivot = this.pivotOf(inst);
      void this.act([ref], () => {
        ref.matrix = rotateAbout(this.isSub(ref) ? ref.matrix : inst.matrix, ref.matrix, pivot, axis, (sign * steps[axis] * Math.PI) / 180);
      });
    };
    const focus = (axis: RotateAxis | null, sign: 1 | -1 = 1) => {
      this.rotateGuide?.focus(axis, sign);
      this.view?.requestRender();
    };
    const row = (label: string, axis: RotateAxis) => {
      const button = (sign: 1 | -1) =>
        h(
          'button',
          {
            type: 'button',
            class: 'small rot-btn',
            'data-axis': axis,
            'data-sign': sign > 0 ? '+' : '-',
            onclick: () => doRotate(axis, sign),
            onmouseenter: () => focus(axis, sign),
            onfocus: () => focus(axis, sign),
            onmouseleave: () => focus(null),
            onblur: () => focus(null),
          },
          sign > 0 ? '+' : '−',
        );
      const minus = button(-1);
      const plus = button(1);
      const label_ = () => {
        minus.setAttribute('aria-label', `${label} minus ${fmtStep(steps[axis])} degrees`);
        plus.setAttribute('aria-label', `${label} plus ${fmtStep(steps[axis])} degrees`);
      };
      label_();
      const input = h('input', {
        type: 'text',
        inputmode: 'decimal',
        class: 'rot-step',
        value: fmtStep(steps[axis]),
        'aria-label': `${label} step in degrees`,
        oninput: () => {
          const v = parseStep(input.value);
          input.toggleAttribute('aria-invalid', v == null);
          minus.disabled = plus.disabled = v == null;
          if (v == null) return;
          steps[axis] = v;
          label_();
          this.drawRotateGuide();
        },
      });
      return h(
        'div',
        { class: 'rp-row' },
        h('span', { class: 'rp-label' }, h('span', { class: 'rot-chip', style: { background: AXIS_COLORS[axis] }, 'aria-hidden': 'true' }), label),
        h('span', { class: 'rot-stepper' }, minus, input, h('span', { class: 'rot-deg', 'aria-hidden': 'true' }, '°'), plus),
      );
    };
    this.showTool(
      this.toolPanel(
        'Rotate',
        `Rotate ${this.unitName(ref)}`,
        h('p', { class: 'pk-current' }, `${this.unitName(ref)} · ${this.isSub(ref) ? 'submodel' : canonicalName(ref.file).replace(/\.dat$/, '')}`),
        row('Spin (up axis)', 'y'),
        row('Tip (side axis)', 'x'),
        row('Roll (front axis)', 'z'),
        pivotLine,
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onclick: () => this.userUndo() }, 'Undo')),
        status,
      ),
    );
    const token = {};
    this.rotateToken = token;
    // a submodel turns about its own middle, kept as a point on the tapped part
    this.rotatePivot = this.isSub(ref) ? apply(invert(p.matrix), ...this.middleOf(this.partsOf(ref))) : null;
    this.drawRotateGuide();
    this.toolRefresh = () => this.drawRotateGuide();
    void this.findRotatePivot(p, token).then((text) => {
      if (text != null && this.rotateToken === token) replace(pivotLine, text);
    });
  }

  // ---- Color tool -----------------------------------------------------------

  /** Match mode: the next tap names the part whose color to copy. */
  private matching: { onSource: (p: PartInstance) => void; cancel: () => void } | null = null;
  /** Redraw the open tool after an edit or Undo (the Color panel's current color). */
  private toolRefresh: (() => void) | null = null;
  /** Names from the LDraw color list, for colors the model does not define. */
  private colorNames = new Map<number, string>();

  private colorName(c: number): string {
    const m = this.model!;
    return m.colors.isKnown(c) ? m.colors.get(c).name : (this.colorNames.get(c) ?? `color ${c}`);
  }

  /** `group`: color these lines together, whatever parts they are. */
  private async openColor(p: PartInstance, group?: RefLine[]) {
    const m = this.model;
    const ref = this.refOf(p);
    if (!m || !ref) return;
    const id = canonicalName(ref.file).replace(/\.dat$/, '');
    const startColor = ref.color;
    // the "All N" scope is fixed when the tool opens, as in the Alternates picker
    const same = group ? group.filter((r) => !readOnlyColor(r.color)) : sameColorRefs(this.modelRefs().map((x) => x.ref), ref, m.hidden);
    let scope: 'one' | 'all' = group ? 'all' : 'one';
    let query = '';
    let list: PickColor[] = [];
    let produced: Produced = { available: false, codes: null };
    /** Warnings already accepted while this panel is open. */
    const accepted = new Set<string>();
    const current = h('div', { class: 'cl-current' });
    const status = h('p', { class: 'muted hint', 'aria-live': 'polite' });
    const matchBox = h('div', { class: 'cl-match' });
    const matchAsk = h('div');
    /** Where the last question was put, so only one is open at a time. */
    let asked: HTMLElement = matchAsk;
    const lists = h('div', { class: 'cl-lists' }, h('p', { class: 'muted hint' }, 'Loading colors…'));
    const name = (c: number) => this.colorName(c);

    const drawCurrent = () => {
      const c = m.colors.get(ref.color);
      const shown = ref.color === MAIN_COLOR ? (this.current?.parts.find((q) => this.refOf(q) === ref)?.color ?? p.color) : null;
      replace(
        current,
        h('span', { class: 'cl-label' }, 'Current'),
        swatch(shown != null ? m.colors.get(shown).value : c.value),
        h('span', null, ref.color === MAIN_COLOR ? ` Main color · LDraw 16 (shows as ${name(shown!)})` : ` ${name(ref.color)} · LDraw ${colorCode(ref.color)}`),
      );
    };

    /** `slot`: where a warning's question goes, by the button that was tapped. */
    const apply = async (code: number, slot: HTMLElement): Promise<void> => {
      replace(asked); // a question about another color is dropped
      const refs = scope === 'all' ? same : [ref];
      if (refs.every((r) => r.color === code)) {
        replace(status, `Already ${name(code)}.`);
        return;
      }
      const uses = sharedSubmodels(m.flatten(m.doc.main), refs.map((r) => ({ file: this.fileOfRef(r), line: r.line })), m.doc.main);
      const warnings = colorWarnings({ from: ref.color, to: code, uses }).filter((w) => !accepted.has(w));
      if (warnings.length) {
        asked = slot;
        if (!(await ask(slot, { text: `${warnings.join('\n\n')}\n\nChange the color to ${name(code)}?`, yes: 'Change color' }))) return;
        for (const w of warnings) accepted.add(w);
        // again from the top: the scope or the color may have changed while it asked
        return apply(code, slot);
      }
      const pick = list.find((c) => c.code === code);
      if (pick) m.colors.add(pick);
      await this.act(refs, () => {
        for (const r of refs) r.color = code;
      });
      const n = refs.length;
      replace(
        status,
        `Color: ${name(code)}${n > 1 ? ` on all ${n}` : ''}. `,
        l4Warning(ref.file, code, produced, name) ? h('strong', { class: 'cl-l4' }, l4Warning(ref.file, code, produced, name)) : null,
      );
      drawLists();
    };

    const drawLists = () => {
      if (!list.length) return;
      const groups = groupColors(list, produced, query);
      const row = (c: PickColor & { produced: boolean }) => {
        const slot = h('div');
        return h(
          'li',
          null,
          h(
            'button',
            { type: 'button', class: `pk-row cl-row${c.code === ref.color ? ' on' : ''}`, 'data-code': String(c.code), onclick: () => void apply(c.code, slot) },
            swatch(c.value),
            h('span', { class: 'pk-text' }, h('span', { class: 'pk-name' }, c.name), h('small', null, `LDraw ${c.code}${c.produced ? ' · produced in this part' : ''}`)),
            c.produced ? h('span', { class: 'badge cl-made', title: 'Rebrickable lists this part in this color' }, icon('check')) : null,
          ),
          slot,
        );
      };
      replace(
        lists,
        produced.available
          ? produced.codes
            ? h('p', { class: 'muted hint' }, `A tick marks the ${produced.codes.length} color${produced.codes.length === 1 ? '' : 's'} Rebrickable lists ${id} in, first in each group. Others get an L4 warning.`)
            : h('p', { class: 'muted hint' }, `Rebrickable has no record of ${id}, so no color is marked.`)
          : h('p', { class: 'muted hint' }, 'Produced colors are not available yet, so none is marked.'),
        ...(groups.length
          ? groups.flatMap((g) => [h('h4', null, g.label), h('ul', { class: 'pk-list' }, ...g.rows.map(row))])
          : [h('p', { class: 'muted hint' }, `No color matches “${query}”.`)]),
      );
    };

    const stopMatch = () => {
      this.matching = null;
      this.stage.classList.remove('matching');
      replace(matchBox, h('button', { type: 'button', class: 'small', onclick: () => startMatch() }, 'Match a part'));
    };
    const startMatch = () => {
      this.stage.classList.add('matching');
      const cancel = h('button', { type: 'button', class: 'small', onclick: () => stopMatch() }, 'Cancel');
      replace(matchBox, h('span', { class: 'cl-prompt' }, 'Tap the part whose color to copy. '), cancel);
      this.matching = {
        cancel: stopMatch,
        onSource: (src) => {
          if (this.refOf(src) === ref) {
            replace(matchBox, h('span', { class: 'cl-prompt' }, 'That is this part: tap another. '), cancel);
            return;
          }
          const code = src.color;
          if (readOnlyColor(code)) {
            replace(matchBox, h('span', { class: 'cl-prompt' }, `${m.partName(src.part)} has ${code === EDGE_COLOR ? 'the edge color 24' : 'a direct color'}, which is not copied: tap another. `), cancel);
            return;
          }
          replace(
            matchBox,
            h('span', { class: 'cl-source' }, swatch(m.colors.get(code).value), ` Copy ${name(code)} (LDraw ${code}) from ${canonicalName(src.part).replace(/\.dat$/, '')}? `),
            h(
              'button',
              {
                type: 'button',
                class: 'small primary',
                onclick: () => {
                  stopMatch();
                  void apply(code, matchAsk);
                },
              },
              'Apply',
            ),
            cancel,
          );
        },
      };
    };

    drawCurrent();
    const readOnly = readOnlyColor(startColor);
    if (readOnly) {
      replace(lists, h('p', { class: 'muted hint' }, `${startColor === EDGE_COLOR ? 'Edge color 24' : 'A direct color'} is left as written: the Color tool does not change it.`));
    } else stopMatch();
    const scopeEl =
      !readOnly && !group && same.length > 1
        ? h(
            'div',
            { class: 'pk-scope', role: 'radiogroup', 'aria-label': 'Which parts to color' },
            ...(['one', 'all'] as const).map((s) =>
              h(
                'label',
                { class: 'inline' },
                h('input', { type: 'radio', name: 'cl-scope', checked: s === scope, onchange: () => (scope = s) }),
                s === 'one' ? ' This one' : ` All ${same.length} ${name(startColor).toLowerCase()} ${id}`,
              ),
            ),
          )
        : null;
    const search = readOnly
      ? null
      : h('input', {
          type: 'search',
          placeholder: 'Search colors by name or number',
          'aria-label': 'Search colors',
          oninput: (e: Event) => {
            query = (e.target as HTMLInputElement).value;
            drawLists();
          },
        });
    this.showTool(
      this.toolPanel(
        'Color',
        `Color of ${m.partName(ref.file)}`,
        h('p', { class: 'pk-current' }, group ? `${group.length} parts selected` : `${m.partName(ref.file)} · ${id}`),
        current,
        scopeEl,
        readOnly ? null : matchBox,
        matchAsk,
        status,
        search,
        lists,
        readOnly ? null : h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onclick: () => this.userUndo() }, 'Undo')),
      ),
    );
    this.toolRefresh = () => {
      drawCurrent();
      drawLists();
    };
    if (readOnly) return;
    const data = await import('../lib/color-data.ts');
    [list, produced] = await Promise.all([data.loadColorList(), data.producedColors(ref.file)]);
    for (const c of list) if (!this.colorNames.has(c.code)) this.colorNames.set(c.code, c.name);
    drawLists();
  }

  /** Connect mode: the next tap names the part (and the spot) to connect the picked part to. */
  private connecting: { ref: RefLine; tap: Vec3 | null } | null = null;
  private connectStatus: HTMLElement | null = null;
  private connectButtons: HTMLElement | null = null;
  private collider: Collider | null = null;

  private openConnect(p: PartInstance) {
    const m = this.model;
    const ref = this.unitOf(p);
    if (!m || !ref) return;
    const tap = this.current?.lastPoint ?? null;
    this.connectStatus = h('p', { 'aria-live': 'polite' }, `Tap the part to connect ${this.unitName(ref)} to, at the spot where it should go.`);
    this.connectButtons = h('div');
    this.showTool(
      this.toolPanel(
        'Connect',
        `Connect ${this.unitName(ref)}`,
        h('p', { class: 'pk-current' }, `${this.unitName(ref)} · ${this.isSub(ref) ? 'submodel' : canonicalName(ref.file).replace(/\.dat$/, '')}`),
        this.connectStatus,
        this.connectButtons,
        h('p', { class: 'muted hint' }, 'Tap again, anywhere, to try there instead. Only places that fit and do not clash are offered, by the same rules as brick check. The part moves on its own: parts attached to it stay where they are.'),
      ),
    );
    this.connecting = { ref, tap };
    this.stage.classList.add('connecting');
    this.drawTools();
  }

  /** Second tap of Connect: move the part to the best free place on the tapped one. */
  private async connectTo(target: PartInstance) {
    const c = this.connecting;
    const m = this.model;
    const point = this.current?.lastPoint;
    if (!c || !m || !point || this.seeking) return;
    if (this.unitOf(target) === c.ref) return this.say('Tap a different part: the one to connect to.');
    this.say('Finding free spots…');
    this.seeking = true;
    try {
      // a second try starts from where the part was
      if (this.spots?.ref === c.ref && this.spots.step && this.undoStack.at(-1) === this.spots.step) this.undo();
      const moving = this.picked && this.unitOf(this.picked) === c.ref ? this.picked : this.partsOf(c.ref)[0];
      if (!moving) return;
      const found = await this.findSpots({ part: moving.part, world: moving.matrix, local: c.ref.matrix, tap: c.tap }, target, point, this.outside(c.ref), this.partsOf(c.ref));
      if (this.connecting !== c || !this.picked) return;
      if (!found.list.length) {
        const { cm } = await this.loadConnect();
        const bare = [moving.part, target.part].find((part) => !cm.snaps(part).length);
        return this.say(
          found.taken
            ? `Every spot found there would clash. Tap another spot or part, or Done.`
            : bare
              ? `No connection data for ${m.partName(bare)}, so it cannot be snapped. Tap another part, or Done.`
              : `${m.partName(moving.part)} has no point that fits ${m.partName(target.part)} near there. Tap another spot or part, or Done.`,
        );
      }
      this.spots = { ref: c.ref, on: m.partName(target.part), list: found.list, at: -1, matrix: c.ref.matrix, step: null };
      await this.placeSpot(0);
    } catch (e) {
      this.say(`Could not load connection data: ${(e as Error).message}`);
    } finally {
      this.seeking = false;
    }
  }

  /** `asking`: the note is a question about these changes, so their buttons wait. */
  private drawSaveBar(note?: Node, asking = false) {
    if (this.draft) {
      this.drawDraftBar();
      if (!note) return;
    }
    const lines = this.edits.size;
    const loose = [...this.pendingLoose.values()];
    const n = lines + loose.length;
    if (!n && !note) {
      this.saveBar.hidden = true;
      replace(this.saveBar);
      return;
    }
    const canSave = this.source instanceof RepoSource;
    const summary = [
      lines ? editSummary(this.pendingEdits(), (c) => this.colorName(c)).replace(/ -> /g, ' → ') : '',
      ...loose.map((a) => `approve loose ${a.parts.length || a.entry.group.length} part${(a.parts.length || a.entry.group.length) === 1 ? '' : 's'}${a.where ? ` in ${a.where}` : ''}`),
    ]
      .filter(Boolean)
      .join('; ');
    replace(
      this.saveBar,
      n ? h('span', null, h('strong', null, `${n} unsaved ${n === 1 ? 'change' : 'changes'}: `), summary) : null,
      n && !asking
        ? h(
            'span',
            { class: 'actions' },
            h('button', { type: 'button', class: 'small primary', disabled: !canSave || this.saving, title: canSave ? 'Commit to the builds repo' : 'Changes to the included model can’t be saved', onclick: () => void this.save() }, this.saving ? 'Saving…' : 'Save'),
            h('button', { type: 'button', class: 'small', disabled: this.saving || !this.undoStack.length, onclick: () => this.undo() }, 'Undo'),
            h('button', { type: 'button', class: 'small', disabled: this.saving, onclick: () => this.undoAll() }, 'Undo all'),
          )
        : null,
      note ?? null,
    );
    this.saveBar.hidden = false;
  }

  /** Commit every unsaved change (line edits and loose approvals) as one commit. */
  private async save() {
    if (!(this.source instanceof RepoSource) || !this.model || this.saving) return;
    const yaml = await this.buildYaml();
    const edits = this.pendingEdits();
    const loose = [...this.pendingLoose.entries()];
    if (!edits.length && !loose.length) return; // undone while build.yaml loaded
    const slug = this.route.slug;
    const mode = saveMode({ locked: yaml ? readBuildYaml(yaml).locked : false, sources: yaml ? readSources(yaml) : [] });
    const groups = loose.length ? `${loose.length} floating group${loose.length === 1 ? '' : 's'} approved as loose (build.yaml loose_ok:; the check then reports ${loose.length === 1 ? 'it' : 'them'} as info)` : '';
    const text = !edits.length
      ? `Save ${groups} to models/${slug}/build.yaml as a commit under your name?`
      : mode.mode === 'in-place'
        ? `Save to models/${slug}/model.mpd${groups ? `, with ${groups},` : ''} as a commit under your name? The check runs on it after.`
        : `${mode.reason}. Save the changed model as a new draft model folder (${slug}-v2 or the next free number), with sources pointing at this one${groups ? ` and ${groups}` : ''}?`;
    const yes = edits.length && mode.mode !== 'in-place' ? 'Save a copy' : 'Save to repo';
    // any change made meanwhile redraws the bar, which drops the question
    const slot = h('div', { class: 'save-ask' });
    this.drawSaveBar(slot, true);
    if (!(await ask(slot, { text, yes }))) {
      this.drawSaveBar();
      this.saveBar.querySelector('button')?.focus();
      return;
    }
    this.saving = true;
    this.drawSaveBar();
    for (const d of this.looseDraws.values()) d();
    try {
      const r = await saveEdits(this.source.client, slug, edits, (c) => this.colorName(c), { loose: loose.map(([, a]) => a) });
      this.edits.clear();
      this.pendingLoose.clear();
      this.undoStack = [];
      this.closeTool();
      this.saving = false;
      const short = r.commit.slice(0, 7);
      const inPlace = r.mode === 'in-place';
      // approvals made into a new version belong to it, not to this model
      if (inPlace) for (const [g, a] of loose) this.looseOk.set(g, a.entry.approved);
      for (const [g] of loose)
        this.looseDraws.get(g)?.(
          h('p', { class: 'muted rec-saved' }, !r.changed ? 'It was already in build.yaml loose_ok:.' : inPlace ? `Commit ${short} added it to build.yaml.` : `Commit ${short} added it to models/${r.slug}/build.yaml.`),
        );
      for (const [g, d] of this.looseDraws) if (!loose.some(([k]) => k === g)) d();
      const what = [edits.length ? `changed models/${r.slug}/model.mpd` : '', r.loose ? `added ${r.loose} group${r.loose === 1 ? '' : 's'} to build.yaml loose_ok:` : ''].filter(Boolean).join(' and ');
      const later = r.removed.length ? ' Reload before editing again (lines were removed).' : '';
      this.drawSaveBar(
        r.mode === 'new-version'
          ? h(
              'span',
              null,
              h('strong', null, 'Saved. '),
              `Commit ${short} made the new draft models/${r.slug}.${later} `,
              h('a', { class: 'button small', href: routeHash({ kind: 'repo', slug: r.slug, tab: 'view' }) }, `Open ${r.slug}`),
              h('button', { type: 'button', class: 'small', onclick: () => (this.saveBar.hidden = true) }, 'OK'),
            )
          : undefined,
      );
      if (r.mode !== 'new-version')
        this.log.say(`Saved. ${!r.changed ? 'Nothing to commit: already in build.yaml loose_ok:.' : `Commit ${short} ${what}. The check runs now; reload in a minute or two for its result.`}${later}`, r.removed.length ? 2 : 1);
    } catch (e) {
      this.saving = false;
      for (const d of this.looseDraws.values()) d();
      this.drawSaveBar(h('div', { class: 'error', role: 'alert' }, h('strong', null, 'Not saved. '), (e as Error).message, ' ', e instanceof GitHubError && e.kind === 'read-only' ? h('a', { href: '#/settings' }, 'Open settings') : null));
    }
  }

  dispose() {
    this.disposed = true;
    if (this.draft) {
      // left the page inside the app: send what is not saved yet, and keep it on the device in case that fails
      if (this.draft.dirty) void this.draft.save().catch(() => {});
      this.draft.stop();
    }
    this.live?.stop();
    clearTimeout(this.flashTimer);
    clearTimeout(this.confirmTimer);
    this.log.dispose();
    document.removeEventListener('visibilitychange', this.visibility);
    window.removeEventListener('beforeunload', this.unloadGuard);
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('fullscreenchange', this.fsChange);
    if (this.fullscreen) this.setFullscreen(false);
    this.wide.removeEventListener?.('change', this.wideHandler);
    for (const s of this.scenes.values()) s.dispose();
    this.diffScene?.dispose();
    this.view?.setModel(null);
    this.view?.dispose();
    this.photos.dispose();
  }
}

// ---- Test record (DECISIONS J9) ---------------------------------------------

/** A check issue's verdict from verdicts.yaml: badge, note, and where it came from. Blocking issues with none say so. */
function verdictEl(e: VerdictEntry | null, blocking: boolean): HTMLElement | null {
  if (!e) return blocking ? h('div', { class: 'verdict none' }, h('span', { class: 'badge verdict verdict-none', title: 'Not in verdicts.yaml: not triaged yet' }, 'no verdict')) : null;
  return h('div', { class: 'verdict' }, verdictBadge(e), e.note ? h('span', { class: 'verdict-note' }, ` ${e.note}`) : null, verdictSource(e));
}

function verdictBadge(e: VerdictEntry): HTMLElement {
  const v = e.verdict;
  return h('span', { class: `badge verdict verdict-${isVerdict(v) ? v : 'unknown'}`, title: isVerdict(v) ? VERDICT_DESC[v] : `Unknown verdict “${v}”` }, isVerdict(v) ? VERDICT_LABEL[v] : v);
}

/** "(J8a, 260f088, 2026-12-14)" */
function verdictSource(e: VerdictEntry): HTMLElement | null {
  const bits = [e.decision, e.commit?.slice(0, 7), e.date].filter(Boolean);
  return bits.length ? h('small', { class: 'muted' }, ` (${bits.join(', ')})`) : null;
}

/** The score history above the levels: official (or first) run, then this check. */
function recordHead(record: VerdictRecord, c: CheckSummary): HTMLElement | null {
  const s = scoreHistory(record, c);
  if (!s.summary) return null;
  return h(
    'p',
    { class: 'score-history', title: runsTitle(record) },
    h('span', { class: 'score-label' }, 'Test record: '),
    h('strong', null, s.summary),
    s.start ? h('small', { class: 'muted' }, ` (from the ${runLabel(s.start)} to this check; verdicts.yaml)`) : null,
  );
}

/** verdicts.yaml entries no longer in check.json: the failures fixed since (J9c). */
function fixedSinceEl(entries: VerdictEntry[]): HTMLElement | null {
  if (!entries.length) return null;
  const LIMIT = 25;
  const li = (e: VerdictEntry) => h('li', null, verdictBadge(e), ' ', h('span', { class: 'fixed-message' }, e.message || `${e.code}: ${e.parts.join(', ')}`), e.note ? h('div', { class: 'verdict-note' }, e.note, verdictSource(e)) : verdictSource(e));
  const ul = h('ul', { class: 'items fixed-items' }, entries.slice(0, LIMIT).map(li));
  if (entries.length > LIMIT) {
    const more = h('li', null, h('button', { class: 'small', onclick: () => { more.remove(); append(ul, entries.slice(LIMIT).map(li)); } }, `Show all ${entries.length}`));
    ul.append(more);
  }
  const byVerdict = new Map<string, number>();
  for (const e of entries) byVerdict.set(e.verdict, (byVerdict.get(e.verdict) ?? 0) + 1);
  const counts = [...byVerdict].map(([v, n]) => `${n} ${isVerdict(v) ? VERDICT_LABEL[v] : v}`).join(', ');
  return h(
    'section',
    { class: 'fixed-since' },
    h('h3', null, `Fixed since (${entries.length})`),
    h('p', { class: 'hint' }, `Failures in verdicts.yaml that this check no longer reports: ${counts}.`),
    ul,
  );
}
