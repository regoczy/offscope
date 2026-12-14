/// <reference lib="dom" />
/**
 * The browser script of the HTML view, inlined into the page. It reads the embedded JSON and
 * renders it. Entry text is untrusted: it reaches the DOM through text nodes only, never as markup.
 */
import { describeResolved, historyNotes } from '../core/resolved';
import type { CommitRef, ResolvedEntry } from '../core/resolved';
import { describeCounts } from '../render/text';
import type { ViewEntry } from '../render/model';
import {
  SORT_KEYS,
  clearFilters,
  facetOptions,
  formatHash,
  initialState,
  isFiltered,
  isResolved,
  parseHash,
  promptFor,
  revealEntry,
  sortLabel,
  tabEntries,
  toggle,
  visibleEntries,
} from './logic';
import type { Facet, PageData, PageEntry, PageState, SortKey, Tab } from './logic';

type Child = Node | string | null | undefined | false;

/** Creates an element; strings among the children become text nodes. */
function h(
  tag: string,
  props: Record<string, string | boolean> = {},
  ...children: Child[]
): HTMLElement {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === false) continue;
    el.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

function readData(): PageData {
  const source = document.getElementById('offscope-data');
  return JSON.parse(source?.textContent ?? '{}') as PageData;
}

const data = readData();
const resolvedEntries = data.model.resolved ?? [];
const entries: PageEntry[] = [...data.model.entries, ...resolvedEntries];
const byId = new Map(entries.map((e) => [e.id, e]));
const historyInfo = data.model.history;
/** The Resolved tab exists when the page was rendered with history (not with --no-history). */
const tabs: readonly Tab[] = historyInfo
  ? ['open', 'decisions', 'resolved']
  : ['open', 'decisions'];

/** A state for this page: a tab it does not have becomes the open work. */
const onPage = (next: PageState): PageState =>
  tabs.includes(next.tab) ? next : { ...next, tab: 'open' };
let state: PageState = onPage(parseHash(location.hash));

const TAB_LABELS: Record<Tab, string> = {
  open: 'Open work',
  decisions: 'Decisions',
  resolved: 'Resolved',
};
const FACET_LABELS: Record<Facet, string> = {
  status: 'Status',
  type: 'Type',
  severity: 'Severity',
  area: 'Area',
};
const FACETS: readonly Facet[] = ['status', 'type', 'severity', 'area'];

const app = document.getElementById('app');
if (!app) throw new Error('offscope: the page has no #app element');

// ---- Static frame -------------------------------------------------------------------------

const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });

const tabButtons = new Map<Tab, HTMLElement>();
const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Entries' });
for (const tab of tabs) {
  const button = h('button', {
    type: 'button',
    class: 'tab',
    role: 'tab',
    id: `tab-${tab}`,
    'aria-controls': 'panel',
  });
  button.addEventListener('click', () => {
    update({ ...state, tab, entry: null });
  });
  tabButtons.set(tab, button);
  tablist.append(button);
}
tablist.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  const step = event.key === 'ArrowRight' ? 1 : tabs.length - 1;
  const next = tabs[(tabs.indexOf(state.tab) + step) % tabs.length] ?? 'open';
  update({ ...state, tab: next, entry: null });
  tabButtons.get(next)?.focus();
  event.preventDefault();
});

const search = h('input', {
  type: 'search',
  class: 'search',
  id: 'search',
  placeholder: 'Search ids, titles, text and files',
  autocomplete: 'off',
  spellcheck: 'false',
}) as HTMLInputElement;
search.value = state.query;
search.addEventListener('input', () => {
  update({ ...state, query: search.value, entry: null }, { keepSearch: true });
});
search.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (search.value !== '') {
    search.value = '';
    update({ ...state, query: '' }, { keepSearch: true });
  } else {
    search.blur();
  }
  event.preventDefault();
});

const facetsBox = h('div', { class: 'facets' });

const sortSelect = h('select', { id: 'sort' }) as HTMLSelectElement;
const sortOptions = new Map<SortKey, HTMLElement>();
for (const key of SORT_KEYS) {
  const option = h('option', { value: key });
  sortOptions.set(key, option);
  sortSelect.append(option);
}
sortSelect.addEventListener('change', () => {
  update({ ...state, sort: sortSelect.value as SortKey });
});

const resultText = h('span', { class: 'result-text' });
const clearButton = h('button', { type: 'button', class: 'link-button' }, 'Clear filters');
clearButton.addEventListener('click', () => {
  search.value = '';
  update(clearFilters(state));
  search.focus();
});

const tabNote = h('div', { class: 'tab-note' });
/** The panel's heading, for the outline: h1 (the page), h2 (the tab), h3 (an entry's sections). */
const panelHeading = h('h2', { class: 'visually-hidden' });
const list = h('ol', { class: 'entries' });
const emptyBox = h('div', { class: 'empty' });

const toolbar = h(
  'div',
  { class: 'toolbar' },
  h('label', { class: 'visually-hidden', for: 'search' }, 'Search the entries'),
  search,
  facetsBox,
);
const resultsBar = h(
  'div',
  { class: 'results-bar' },
  h('span', {}, resultText, clearButton),
  h('label', {}, 'Sort', sortSelect),
);
const panel = h(
  'div',
  { id: 'panel', role: 'tabpanel' },
  panelHeading,
  tabNote,
  toolbar,
  resultsBar,
  list,
  emptyBox,
);

const notes: Child[] = [];
if (data.filtered) {
  notes.push(
    h(
      'p',
      { class: 'note' },
      `This page was rendered with filters: it shows ${String(data.model.entries.length)} of the log's ${String(data.model.counts.total)} entries${data.model.resolved === undefined ? '' : ', and only the resolved entries that pass the same filters'}.`,
    ),
  );
}
const summary = document.getElementById('summary');
if (summary) summary.textContent = `${describeCounts(data.model.counts)}.`;

app.replaceChildren(...notes.filter((n): n is Node => n instanceof Node), tablist, panel, status);

// ---- Entries ------------------------------------------------------------------------------

interface EntryElement {
  item: HTMLElement;
  details: HTMLDetailsElement;
  /** Adds the body, once; it is built when the entry is first opened. */
  build: () => void;
}

/** Entry elements are built once and reused, so that their open state survives filtering. */
const entryElements = new Map<string, EntryElement>();

function idRef(id: string): Node {
  if (!byId.has(id)) {
    return h('span', { class: 'mono', title: 'Not on this page' }, id);
  }
  const link = h(
    'a',
    { class: 'idlink', href: `#${formatHash({ ...initialState(), entry: id })}` },
    id,
  );
  link.addEventListener('click', (event) => {
    event.preventDefault();
    show(id);
  });
  return link;
}

function joined(nodes: Node[]): Node[] {
  return nodes.flatMap((node, i) => (i === 0 ? [node] : [document.createTextNode(', '), node]));
}

function textSection(label: string, text: string | undefined): Child {
  if (text === undefined) return null;
  return h('section', { class: 'text-section' }, h('h3', {}, label), h('p', { dir: 'auto' }, text));
}

const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

function daysAgo(logged: string): string {
  const [y, m, d] = logged.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return '';
  const then = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today.getTime() - then.getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  return `${plural(days, 'day')} ago`;
}

/** A commit: its short hash and its subject, as text. */
function commitRef(commit: CommitRef): Node {
  return h(
    'span',
    { class: 'commit' },
    h('code', { title: commit.hash }, commit.short),
    ' ',
    h('span', { dir: 'auto' }, commit.subject),
  );
}

/** The body of a resolved entry: when and by which commits, then its last text. */
function resolvedBody(entry: ResolvedEntry): HTMLElement {
  const facts: Child[] = [];
  const fact = (label: string, ...value: Child[]) => {
    facts.push(h('dt', {}, label), h('dd', {}, ...value));
  };
  fact(
    'Resolved',
    `${entry.resolved} `,
    entry.days_open !== null &&
      h('span', { class: 'hint' }, `(after ${plural(entry.days_open, 'day')})`),
  );
  fact('Resolved by', commitRef(entry.resolved_by));
  fact('Logged', entry.logged ?? h('span', { class: 'hint' }, 'not recorded'));
  if (entry.logged_by) fact('Logged by', commitRef(entry.logged_by));
  if (entry.status !== undefined) fact('Last status', entry.status);
  if (entry.blocked_by && entry.blocked_by.length > 0) {
    fact('Blocked by', ...joined(entry.blocked_by.map(idRef)));
  }
  if (entry.files !== undefined) {
    fact(
      'Files',
      entry.files.length === 0
        ? h('span', { class: 'hint' }, 'none')
        : h(
            'ul',
            { class: 'files' },
            ...entry.files.map((file) => h('li', {}, h('code', {}, file))),
          ),
    );
  }
  return h(
    'div',
    { class: 'entry-body' },
    h('dl', { class: 'facts' }, ...facts),
    textSection('Blocked because', entry.blocked_reason),
    textSection('Resolution', entry.resolution),
    textSection('Finding', entry.finding),
    textSection('Trigger', entry.trigger),
    textSection('Notes', entry.notes),
  );
}

function copyButton(entry: ViewEntry): HTMLElement {
  const hint = h('span', { class: 'hint' });
  const button = h('button', { type: 'button', class: 'button' }, 'Copy prompt');
  const box = h('div', { class: 'actions' }, button, hint);
  let manual: HTMLElement | null = null;

  const done = () => {
    hint.textContent = 'Copied. Paste it into a coding session.';
    status.textContent = `Prompt for ${entry.id} copied.`;
  };
  const showManual = (text: string) => {
    hint.textContent = 'The browser did not allow copying; select the text and copy it.';
    if (manual === null) {
      const area = h('textarea', {
        readonly: true,
        'aria-label': `Prompt for ${entry.id}`,
      }) as HTMLTextAreaElement;
      area.value = text;
      manual = h('div', { class: 'manual-copy' }, area);
      box.after(manual);
    }
    const area = manual.querySelector('textarea');
    area?.focus();
    area?.select();
  };
  const legacyCopy = (text: string): boolean => {
    const area = h('textarea', { readonly: true, class: 'visually-hidden' }) as HTMLTextAreaElement;
    area.value = text;
    document.body.append(area);
    area.select();
    let ok: boolean;
    try {
      // Deprecated, but the only copy that works where the Clipboard API is missing or refused.
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    button.focus();
    return ok;
  };

  button.addEventListener('click', () => {
    const text = promptFor(entry, data.model.file);
    const clipboard = (navigator as Partial<Navigator>).clipboard;
    if (clipboard === undefined) {
      if (legacyCopy(text)) done();
      else showManual(text);
      return;
    }
    clipboard.writeText(text).then(done, () => {
      if (legacyCopy(text)) done();
      else showManual(text);
    });
  });
  return box;
}

function entryBody(entry: ViewEntry): HTMLElement {
  const facts: Child[] = [];
  const fact = (label: string, ...value: Child[]) => {
    facts.push(h('dt', {}, label), h('dd', {}, ...value));
  };
  if (entry.status === 'blocked' && entry.blocked_by) {
    fact('Blocked by', ...joined(entry.blocked_by.map(idRef)));
  }
  if (entry.blocks.length > 0) fact('Blocks', ...joined(entry.blocks.map(idRef)));
  // Status, type, severity and area are the badges of the summary line.
  fact(
    'Files',
    entry.files.length === 0
      ? h('span', { class: 'hint' }, 'none')
      : h(
          'ul',
          { class: 'files' },
          ...entry.files.map((file) =>
            h(
              'li',
              {},
              h('code', {}, file),
              entry.missing_files.includes(file) &&
                h('span', { class: 'missing', title: 'This path does not exist' }, 'missing'),
            ),
          ),
        ),
  );
  fact('Logged', `${entry.logged} `, h('span', { class: 'hint' }, `(${daysAgo(entry.logged)})`));

  return h(
    'div',
    { class: 'entry-body' },
    h('dl', { class: 'facts' }, ...facts),
    textSection('Blocked because', entry.blocked_reason),
    textSection('Resolution', entry.resolution),
    textSection('Finding', entry.finding),
    textSection('Trigger', entry.trigger),
    textSection('Notes', entry.notes),
    entry.status !== 'wontfix' && copyButton(entry),
  );
}

const SEVERITY_CLASSES = new Set(['low', 'medium', 'high']);

function badgesOf(entry: PageEntry): HTMLElement {
  const resolved = isResolved(entry);
  const severity = entry.severity;
  return h(
    'span',
    { class: 'badges' },
    resolved && h('span', { class: 'badge resolved' }, `resolved ${entry.resolved}`),
    !resolved && entry.status === 'blocked' && h('span', { class: 'badge blocked' }, 'blocked'),
    !resolved && entry.status === 'wontfix' && h('span', { class: 'badge' }, 'wontfix'),
    severity !== undefined &&
      h(
        'span',
        { class: SEVERITY_CLASSES.has(severity) ? `badge sev-${severity}` : 'badge', dir: 'auto' },
        severity,
      ),
    entry.type !== undefined && h('span', { class: 'badge', dir: 'auto' }, entry.type),
    entry.area !== undefined &&
      h('span', { class: 'badge area', dir: 'auto', title: entry.area }, entry.area),
  );
}

function entryElement(entry: PageEntry): EntryElement {
  const existing = entryElements.get(entry.id);
  if (existing) return existing;
  const badges = badgesOf(entry);
  const details = h(
    'details',
    {},
    h(
      'summary',
      {},
      h('span', { class: 'entry-id' }, entry.id),
      h('span', { class: 'entry-title', dir: 'auto' }, entry.title ?? '(no title)'),
      badges,
    ),
  ) as HTMLDetailsElement;
  // The body is built when the entry is first opened: a long log renders fast.
  let built = false;
  const build = () => {
    if (built) return;
    built = true;
    details.append(isResolved(entry) ? resolvedBody(entry) : entryBody(entry));
  };
  details.addEventListener('toggle', () => {
    if (details.open) build();
  });
  details.querySelector('summary')?.addEventListener('click', build);
  const kind = isResolved(entry) ? 'status-resolved' : `status-${entry.status}`;
  const severity =
    entry.severity !== undefined && SEVERITY_CLASSES.has(entry.severity)
      ? `sev-${entry.severity}`
      : '';
  const item = h('li', { class: `entry ${severity} ${kind}`, id: `entry-${entry.id}` }, details);
  const result = { item, details, build };
  entryElements.set(entry.id, result);
  return result;
}

function openEntry(id: string) {
  const entry = byId.get(id);
  if (!entry) return;
  const element = entryElement(entry);
  element.build();
  element.details.open = true;
  try {
    element.item.scrollIntoView({ block: 'start' });
  } catch {
    // Not every DOM implements it (jsdom does not); opening the entry is what matters.
  }
  element.details.querySelector('summary')?.focus();
}

// ---- Rendering ----------------------------------------------------------------------------

function renderTabs() {
  for (const [tab, button] of tabButtons) {
    const selected = tab === state.tab;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    button.replaceChildren(
      h('span', {}, TAB_LABELS[tab]),
      h('span', { class: 'count' }, String(tabEntries(entries, tab).length)),
    );
  }
  document.getElementById('panel')?.setAttribute('aria-labelledby', `tab-${state.tab}`);
  panelHeading.textContent = TAB_LABELS[state.tab];
}

function renderFacets() {
  const focused = document.activeElement?.getAttribute('data-key') ?? null;
  const rows: Node[] = [];
  for (const facet of FACETS) {
    const options = facetOptions(entries, state, facet);
    if (options.length === 0) continue;
    const labelId = `facet-${facet}`;
    rows.push(
      h('span', { class: 'facet-label', id: labelId }, FACET_LABELS[facet]),
      h(
        'div',
        { class: 'chips', role: 'group', 'aria-labelledby': labelId },
        ...options.map((option) => {
          const chip = h(
            'button',
            {
              type: 'button',
              class: option.count === 0 ? 'chip chip-zero' : 'chip',
              'aria-pressed': String(option.selected),
              'data-key': `${facet}:${option.value}`,
            },
            h('span', { dir: 'auto' }, option.value),
            h('span', { class: 'n' }, String(option.count)),
          );
          chip.addEventListener('click', () => {
            update(toggle(state, facet, option.value));
          });
          return chip;
        }),
      ),
    );
  }
  facetsBox.replaceChildren(...rows);
  if (focused !== null) {
    for (const chip of facetsBox.querySelectorAll('[data-key]')) {
      if (chip.getAttribute('data-key') === focused) (chip as HTMLElement).focus();
    }
  }
}

function renderList() {
  const inTab = tabEntries(entries, state.tab);
  const visible = visibleEntries(entries, state);
  list.replaceChildren(...visible.map((e) => entryElement(e).item));

  const noun = (n: number) => {
    if (state.tab === 'decisions') return n === 1 ? 'decision' : 'decisions';
    if (state.tab === 'resolved') return n === 1 ? 'resolved entry' : 'resolved entries';
    return n === 1 ? 'open entry' : 'open entries';
  };
  const filtered = isFiltered(state);
  resultText.textContent = filtered
    ? `${String(visible.length)} of ${String(inTab.length)} ${noun(inTab.length)} match`
    : `${String(inTab.length)} ${noun(inTab.length)}`;
  clearButton.hidden = !filtered;
  status.textContent = resultText.textContent;

  // A tab without entries has nothing to search, filter or sort.
  toolbar.hidden = inTab.length === 0;
  resultsBar.hidden = inTab.length === 0;
  emptyBox.hidden = visible.length > 0;
  if (visible.length === 0) {
    if (inTab.length > 0) {
      emptyBox.replaceChildren(
        h('strong', {}, 'No entries match.'),
        'Change the search or the filters, or clear them.',
      );
    } else if (state.tab === 'resolved') {
      emptyBox.replaceChildren(...resolvedEmpty());
    } else if (state.tab === 'open') {
      emptyBox.replaceChildren(
        h('strong', {}, 'No open entries.'),
        'Findings outside the current task are logged with "offscope add".',
      );
    } else {
      emptyBox.replaceChildren(
        h('strong', {}, 'No decisions.'),
        'A wontfix entry records a finding that is deliberately left as it is.',
      );
    }
  }
}

/** Why the Resolved tab has no entries. */
function resolvedEmpty(): (Node | string)[] {
  const file = data.model.file;
  if (historyInfo && !historyInfo.available) {
    return [
      h('strong', {}, 'No git history.'),
      `Resolved entries are read from the git history of ${file}, which is not available here: ${historyInfo.reason ?? 'unknown reason'}.`,
    ];
  }
  const never = historyInfo?.commits === 0 ? ` ${file} has not been committed yet.` : '';
  return [
    h('strong', {}, 'No resolved entries.'),
    `Resolving an entry deletes it from the log; the commit that does so appears here.${never}`,
  ];
}

/** The summary above the Resolved tab: how many, the median days open, how complete. */
function renderTabNote() {
  const show = state.tab === 'resolved' && historyInfo?.available === true;
  tabNote.hidden = !show;
  if (!show) return;
  const file = data.model.file;
  const read = `Read from ${plural(historyInfo.commits, 'commit')} that changed ${file}.`;
  const summary =
    resolvedEntries.length === 0 ? read : `${describeResolved(resolvedEntries)}. ${read}`;
  tabNote.replaceChildren(
    h('p', {}, summary),
    ...historyNotes(historyInfo, file).map((note) => h('p', { class: 'warning' }, note)),
  );
}

/** The hash this script wrote last: its own `hashchange` is not a navigation. */
let written: string | null = null;

/** Keeps the state in the address without adding a history entry per change. */
function writeHash() {
  const hash = formatHash(state);
  if (location.hash.replace(/^#/, '') === hash) return;
  try {
    history.replaceState(null, '', hash === '' ? location.pathname + location.search : `#${hash}`);
  } catch {
    // Some browsers refuse history changes on file: pages; replacing the location works there.
    written = `#${hash}`;
    location.replace(`#${hash}`);
  }
}

function update(next: PageState, options: { keepSearch?: boolean } = {}) {
  state = onPage(next);
  if (!options.keepSearch && search.value !== state.query) search.value = state.query;
  for (const [key, option] of sortOptions) option.textContent = sortLabel(key, state.tab);
  sortSelect.value = state.sort;
  renderTabs();
  renderTabNote();
  renderFacets();
  renderList();
  writeHash();
}

function show(id: string) {
  const next = revealEntry(entries, state, id);
  if (next === null) return;
  update(next);
  openEntry(id);
}

window.addEventListener('hashchange', () => {
  if (written !== null && location.hash === written.replace(/^#$/, '')) {
    written = null;
    return;
  }
  written = null;
  const parsed = parseHash(location.hash);
  const revealed = parsed.entry === null ? null : revealEntry(entries, parsed, parsed.entry);
  update(revealed ?? parsed);
  if (revealed?.entry) openEntry(revealed.entry);
});

document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as HTMLElement | null;
  const tag = target?.tagName ?? '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
    return;
  }
  event.preventDefault();
  search.focus();
  search.select();
});

// ---- Start --------------------------------------------------------------------------------

const initial = state.entry === null ? null : revealEntry(entries, state, state.entry);
update(initial ?? state);
if (initial?.entry) {
  const id = initial.entry;
  // A reload would restore the old scroll position over the entry the address names.
  history.scrollRestoration = 'manual';
  openEntry(id);
  requestAnimationFrame(() => {
    openEntry(id);
  });
}
