// The HTML page (src/render/html.ts) with the real browser script, run in jsdom.
import { createHash } from 'node:crypto';
import { JSDOM, VirtualConsole } from 'jsdom';
import { script, style } from 'offscope:view-assets';
import { describe, expect, it } from 'vitest';
import type { ViewEntry, ViewModel } from '../../src/render/model';
import { contentSecurityPolicy, embeddedJson, escapeHtml, renderHtml } from '../../src/render/html';
import type { PageData } from '../../src/view/logic';
import { blocked, viewEntry, viewModel, wontfix } from '../helpers/view';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

function page(model: ViewModel, more: { project?: string; filtered?: boolean } = {}): string {
  return renderHtml({
    model,
    project: more.project ?? 'demo',
    filtered: more.filtered ?? false,
    version: '1.2.3',
    assets: { script, style },
  });
}

interface Loaded {
  dom: JSDOM;
  doc: Document;
  errors: string[];
}

/** Loads the page in jsdom and runs its script; `clipboard` installs a fake Clipboard API. */
function load(
  html: string,
  options: { hash?: string; clipboard?: (text: string) => Promise<void> } = {},
): Loaded {
  const errors: string[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => errors.push(error.message));
  virtualConsole.on('error', (message: unknown) => errors.push(String(message)));
  const dom = new JSDOM(html, {
    url: `file:///C:/tmp/page.html${options.hash ?? ''}`,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      const { clipboard } = options;
      if (clipboard) {
        Object.defineProperty(window.navigator, 'clipboard', {
          value: { writeText: clipboard },
        });
      }
    },
  });
  return { dom, doc: dom.window.document, errors };
}

const $ = (doc: Document, selector: string): HTMLElement => {
  const el = doc.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`no element matches ${selector}`);
  return el;
};
const visibleIds = (doc: Document) =>
  [...doc.querySelectorAll('.entries > li')].map((li) => li.id.replace(/^entry-/, ''));
const openAll = (doc: Document) => {
  for (const summary of doc.querySelectorAll<HTMLElement>('summary')) summary.click();
};

const REALISTIC = viewModel([
  viewEntry('TODO-1', {
    title: 'Export button stays enabled',
    severity: 'high',
    files: ['src/app/export.ts', 'src/gone.ts'],
    missing_files: ['src/gone.ts'],
    notes: 'Disable it.',
  }),
  blocked('TODO-2', ['TODO-1'], { type: 'improvement', area: 'api' }),
  wontfix('TODO-3', { area: 'tooling' }),
  viewEntry('TODO-4', { area: 'api', severity: 'medium' }),
]);

describe('renderHtml', () => {
  it('allows exactly its own script and style in the Content-Security-Policy', () => {
    const html = page(REALISTIC);
    const hash = (text: string) => createHash('sha256').update(text).digest('base64');
    const { doc } = load(html);
    const csp = $(doc, 'meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toBe(
      `default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(style)}'; img-src data:; base-uri 'none'; form-action 'none'`,
    );
    expect(csp).toBe(contentSecurityPolicy({ script, style }));
    const inline = [...doc.querySelectorAll('script:not([type])')].map((s) => s.textContent);
    expect(inline).toEqual([script]);
    expect(doc.querySelector('style')?.textContent).toBe(style);
    // The CSP must come before anything it governs.
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<style>'));
  });

  it('embeds the data as ASCII JSON that cannot end its element', () => {
    const title = `</script><!-- <script> & ${cp(0xe9, 0x2028, 0x1f600)}`;
    const model = viewModel([viewEntry('TODO-1', { title })]);
    const html = page(model);
    const start = html.indexOf('<script type="application/json" id="offscope-data">');
    const json = html.slice(start).split('>')[1]?.split('</script')[0] ?? '';
    expect(json).toMatch(/^[\x20-\x7e]*$/);
    expect(json).not.toMatch(/[<>&]/);
    const data = JSON.parse(json) as PageData;
    expect(data).toEqual({ project: 'demo', model, filtered: false });
    expect(embeddedJson('<&>')).toBe('"\\u003c\\u0026\\u003e"');
  });

  it('contains no external reference', () => {
    const html = page(REALISTIC);
    expect(html).not.toMatch(/\b(?:https?|ftp|wss?):/i);
    expect(html).not.toMatch(/@import|url\(/i);
    expect(script).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
    const { doc } = load(html);
    openAll(doc);
    const refs = [...doc.querySelectorAll('[src], [href], [action], [srcset], [poster]')].map(
      (el) =>
        el.getAttribute('src') ??
        el.getAttribute('href') ??
        el.getAttribute('action') ??
        el.getAttribute('srcset') ??
        el.getAttribute('poster'),
    );
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ref).toMatch(/^(?:data:|#)/);
  });

  it('escapes the static text of the page', () => {
    expect(escapeHtml(`<a href="x" title='y'>&`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;',
    );
    const { doc } = load(page(viewModel([], '<b>x.yaml'), { project: '<img src=x onerror=1>' }));
    expect($(doc, 'h1').textContent).toBe('<img src=x onerror=1>');
    expect($(doc, '.meta code').textContent).toBe('<b>x.yaml');
    expect(doc.querySelector('img, b')).toBeNull();
    expect(doc.title).toBe('<img src=x onerror=1> - out-of-scope findings');
  });
});

describe('hostile entry text', () => {
  const longWord = 'x'.repeat(5000);
  const hostile: Partial<ViewEntry> = {
    title: '</script><img src=x onerror=alert(1)><!-- &amp; &lt;b&gt;',
    area: '"><svg onload=alert(2)>',
    files: ['a<b>.ts', 'javascript:alert(3)'],
    missing_files: ['javascript:alert(3)'],
    finding: `<b>bold</b> ${cp(0x202e)}evil${cp(0x202c)} ${cp(0x645, 0x631, 0x62d, 0x628, 0x627)} ${longWord}`,
    trigger: '<script>alert(4)</script>',
    notes: 'one\n<a href="javascript:alert(5)">x</a>',
  };
  const model = viewModel([
    viewEntry('TODO-1', hostile),
    blocked('TODO-2', ['TODO-1'], { blocked_reason: `' onmouseover='alert(6)` }),
  ]);

  it('ends up as text: no element, attribute or script comes from an entry', () => {
    const { doc, errors } = load(page(model));
    openAll(doc);
    expect(errors).toEqual([]);
    expect(doc.scripts).toHaveLength(2);
    expect(doc.querySelector('img, svg, b, iframe, object, embed, a[href^="javascript"]')).toBe(
      null,
    );
    for (const el of doc.querySelectorAll('*')) {
      for (const attr of el.attributes) expect(attr.name).not.toMatch(/^on/i);
    }
    const tags = new Set([...doc.body.querySelectorAll('*')].map((el) => el.tagName.toLowerCase()));
    const allowed =
      'a button code dd details div dl dt h1 h3 header footer kbd label li main noscript ol option p script section select span summary input ul'.split(
        ' ',
      );
    expect([...tags].filter((t) => !allowed.includes(t))).toEqual([]);

    const item = $(doc, '#entry-TODO-1');
    expect($(doc, '#entry-TODO-1 .entry-title').textContent).toBe(hostile.title);
    expect(item.textContent).toContain(hostile.area);
    expect(item.textContent).toContain(hostile.finding);
    expect(item.textContent).toContain(hostile.trigger);
    expect(item.textContent).toContain(hostile.notes);
    expect([...item.querySelectorAll('.files code')].map((c) => c.textContent)).toEqual(
      hostile.files,
    );
    expect($(doc, '#entry-TODO-2').textContent).toContain(`' onmouseover='alert(6)`);
  });

  it('isolates the direction of every text', () => {
    const { doc } = load(page(model));
    openAll(doc);
    expect($(doc, '#entry-TODO-1 .entry-title').getAttribute('dir')).toBe('auto');
    for (const p of doc.querySelectorAll('.text-section p'))
      expect(p.getAttribute('dir')).toBe('auto');
  });
});

describe('the page', () => {
  it('opens on the open work, with the decisions on their own tab', () => {
    const { doc } = load(page(REALISTIC));
    expect(visibleIds(doc)).toEqual(['TODO-1', 'TODO-2', 'TODO-4']);
    expect($(doc, '#tab-open').textContent).toBe('Open work3');
    expect($(doc, '#tab-decisions').textContent).toBe('Decisions1');
    expect($(doc, '#tab-open').getAttribute('aria-selected')).toBe('true');
    expect($(doc, '.result-text').textContent).toBe('3 open entries');
    expect($(doc, '#summary').textContent).toBe('3 open (1 blocked), 1 wontfix.');
    $(doc, '#tab-decisions').click();
    expect(visibleIds(doc)).toEqual(['TODO-3']);
    expect($(doc, '.result-text').textContent).toBe('1 decision');
  });

  it('shows the facts, the missing paths and the copy button only on the open work', () => {
    const { doc } = load(page(REALISTIC));
    $(doc, '#entry-TODO-1 summary').click();
    const facts = [...doc.querySelectorAll('#entry-TODO-1 dt')].map((d) => d.textContent);
    expect(facts).toEqual(['Blocks', 'Files', 'Logged']);
    expect($(doc, '#entry-TODO-1 .files').textContent).toBe('src/app/export.tssrc/gone.tsmissing');
    expect(doc.querySelector('#entry-TODO-1 .button')?.textContent).toBe('Copy prompt');
    $(doc, '#tab-decisions').click();
    $(doc, '#entry-TODO-3 summary').click();
    expect(doc.querySelector('#entry-TODO-3 .button')).toBeNull();
    expect($(doc, '#entry-TODO-3').textContent).toContain('Tolerated.');
  });

  it('filters by search and chips and keeps the state in the hash', () => {
    const { dom, doc } = load(page(REALISTIC));
    const search = $(doc, '#search') as HTMLInputElement;
    search.value = 'todo-4';
    search.dispatchEvent(new dom.window.Event('input'));
    expect(visibleIds(doc)).toEqual(['TODO-4']);
    expect($(doc, '.result-text').textContent).toBe('1 of 3 open entries match');
    expect(dom.window.location.hash).toBe('#q=todo-4');

    search.value = '';
    search.dispatchEvent(new dom.window.Event('input'));
    $(doc, '[data-key="area:api"]').click();
    expect(visibleIds(doc)).toEqual(['TODO-2', 'TODO-4']);
    expect($(doc, '[data-key="area:api"]').getAttribute('aria-pressed')).toBe('true');
    $(doc, '[data-key="severity:medium"]').focus();
    $(doc, '[data-key="severity:medium"]').click();
    expect(visibleIds(doc)).toEqual(['TODO-4']);
    expect(dom.window.location.hash).toBe('#severity=medium&area=api');
    // The chip keeps the focus across the re-rendering.
    expect(doc.activeElement?.getAttribute('data-key')).toBe('severity:medium');

    $(doc, '.link-button').click();
    expect(visibleIds(doc)).toEqual(['TODO-1', 'TODO-2', 'TODO-4']);
    expect(dom.window.location.hash).toBe('');
  });

  it('restores the state from the address and opens the named entry', () => {
    const { doc } = load(page(REALISTIC), { hash: '#tab=decisions&area=tooling&entry=TODO-3' });
    expect($(doc, '#tab-decisions').getAttribute('aria-selected')).toBe('true');
    expect(visibleIds(doc)).toEqual(['TODO-3']);
    expect(($(doc, '#entry-TODO-3 details') as HTMLDetailsElement).open).toBe(true);
  });

  it('follows a blocker link to its entry, clearing filters that hide it', () => {
    const { dom, doc } = load(page(REALISTIC), { hash: '#area=api' });
    $(doc, '#entry-TODO-2 summary').click();
    const link = $(doc, '#entry-TODO-2 a.idlink');
    expect(link.getAttribute('href')).toBe('#entry=TODO-1');
    link.click();
    expect(visibleIds(doc)).toContain('TODO-1');
    expect(($(doc, '#entry-TODO-1 details') as HTMLDetailsElement).open).toBe(true);
    expect(dom.window.location.hash).toBe('#entry=TODO-1');
  });

  it('names an id that is not on the page without a link', () => {
    const model = viewModel([blocked('TODO-2', ['TODO-1'])]);
    const { doc } = load(page(model, { filtered: true }));
    $(doc, '#entry-TODO-2 summary').click();
    expect(doc.querySelector('#entry-TODO-2 a')).toBeNull();
    expect($(doc, '#entry-TODO-2 dd').textContent).toBe('TODO-1');
    expect($(doc, '.note').textContent).toContain('shows 1 of the log');
  });

  it('copies the prompt with the Clipboard API', async () => {
    const copied: string[] = [];
    const { doc } = load(page(REALISTIC), {
      clipboard: (text) => {
        copied.push(text);
        return Promise.resolve();
      },
    });
    $(doc, '#entry-TODO-1 summary').click();
    $(doc, '#entry-TODO-1 .button').click();
    await Promise.resolve();
    expect(copied).toHaveLength(1);
    expect(copied[0]).toMatch(/^Fix TODO-1 from the out-of-scope findings log \(TODO\.yaml\)/);
    expect($(doc, '#entry-TODO-1 .actions .hint').textContent).toContain('Copied');
  });

  it('shows the prompt to copy by hand when the browser refuses', async () => {
    const { doc } = load(page(REALISTIC), { clipboard: () => Promise.reject(new Error('no')) });
    // jsdom has no execCommand('copy'): the last resort must take over.
    $(doc, '#entry-TODO-1 summary').click();
    $(doc, '#entry-TODO-1 .button').click();
    await new Promise((done) => setTimeout(done, 0));
    const area = $(doc, '#entry-TODO-1 .manual-copy textarea') as HTMLTextAreaElement;
    expect(area.value).toMatch(/^Fix TODO-1 /);
    expect(doc.activeElement).toBe(area);
  });

  it('says so when a tab is empty, without a toolbar', () => {
    const { doc } = load(page(viewModel([])));
    expect(visibleIds(doc)).toEqual([]);
    expect($(doc, '.empty').textContent).toContain('No open entries.');
    expect($(doc, '.toolbar').hidden).toBe(true);
    $(doc, '#tab-decisions').click();
    expect($(doc, '.empty').textContent).toContain('No decisions.');
  });

  it('says so when nothing matches', () => {
    const { doc } = load(page(REALISTIC), { hash: '#q=nothing-like-this' });
    expect($(doc, '.empty').textContent).toContain('No entries match.');
    expect($(doc, '.toolbar').hidden).toBe(false);
    expect($(doc, '.link-button').hidden).toBe(false);
  });

  it('focuses the search on "/" and clears it on Escape', () => {
    const { dom, doc } = load(page(REALISTIC), { hash: '#q=todo-4' });
    const search = $(doc, '#search') as HTMLInputElement;
    expect(search.value).toBe('todo-4');
    doc.body.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '/', bubbles: true }));
    expect(doc.activeElement).toBe(search);
    search.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(search.value).toBe('');
    expect(visibleIds(doc)).toEqual(['TODO-1', 'TODO-2', 'TODO-4']);
  });

  it('moves between tabs with the arrow keys', () => {
    const { dom, doc } = load(page(REALISTIC));
    $(doc, '#tab-open').dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    expect(doc.activeElement?.id).toBe('tab-decisions');
    expect(visibleIds(doc)).toEqual(['TODO-3']);
  });

  it('sorts', () => {
    const { dom, doc } = load(page(REALISTIC));
    const sort = $(doc, '#sort') as HTMLSelectElement;
    sort.value = 'severity';
    sort.dispatchEvent(new dom.window.Event('change'));
    expect(visibleIds(doc)).toEqual(['TODO-1', 'TODO-4', 'TODO-2']);
    expect(dom.window.location.hash).toBe('#sort=severity');
  });
});
