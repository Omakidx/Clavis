import { GROUPS, hrefFor } from './catalog';

/** The preview's front page: every screen and state, plus the switcher for the scenario behind them. */
const app = document.getElementById('app')!;

const PRESETS: { id: string; label: string; hint: string }[] = [
  {
    id: 'signed-in',
    label: 'Signed in',
    hint: 'Account awwalm513@gmail.com, key connected, full library',
  },
  { id: 'signed-out', label: 'Signed out', hint: 'No account, key connected, full library' },
  { id: 'no-key', label: 'No Groq key', hint: 'Signed out, no key, full library' },
  { id: 'empty-library', label: 'Empty library', hint: 'Signed in, no saved words or documents' },
];
const EXTRA = [
  {
    name: 'site',
    label: 'Website access',
    options: [
      ['', 'on'],
      ['off', 'off'],
    ],
  },
  {
    name: 'disclosure',
    label: 'First-send disclosure',
    options: [
      ['', 'accepted'],
      ['pending', 'pending'],
    ],
  },
  {
    name: 'ai',
    label: 'Groq behaviour',
    options: [
      ['', 'ok'],
      ['slow', 'slow'],
      ['ratelimit', 'rate limited'],
      ['badkey', 'key rejected'],
      ['offline', 'offline'],
    ],
  },
  {
    name: 'api',
    label: 'Clavis API',
    options: [
      ['', 'ok'],
      ['offline', 'offline'],
    ],
  },
  {
    name: 'latency',
    label: 'Reply delay',
    options: [
      ['', 'none'],
      ['1500', '1.5 s'],
      ['4000', '4 s'],
    ],
  },
] as const;

const saved = (): URLSearchParams => {
  try {
    return new URLSearchParams(localStorage.getItem('clavis-preview.scenario') ?? '');
  } catch {
    return new URLSearchParams();
  }
};
const current = new URLSearchParams(
  location.search.length > 1 ? location.search : saved().toString(),
);
if (!current.has('state')) current.set('state', 'signed-in');

function remember(): void {
  try {
    localStorage.setItem('clavis-preview.scenario', current.toString());
  } catch {
    // Private mode: the choice lives in this page's address only.
  }
  const url = new URL(location.href);
  url.search = current.toString();
  history.replaceState(null, '', url);
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

function render(): void {
  remember();
  app.replaceChildren();

  app.append(
    h('h1', {}, 'Clavis UI preview'),
    h(
      'p',
      { class: 'lead' },
      'Every extension screen as an ordinary web page, for restyling with the element picker. The real React and Preact UI and the real background run in the page; only Chrome, the Groq API and the Clavis API are stand-ins. Each page load starts from fresh sample data.',
    ),
  );

  const switcher = h('section', { class: 'switcher', 'aria-label': 'Scenario' });
  switcher.append(h('h2', {}, 'State'));
  const presets = h('div', { class: 'row', role: 'group', 'aria-label': 'State preset' });
  for (const preset of PRESETS) {
    const button = h(
      'button',
      {
        type: 'button',
        title: preset.hint,
        'aria-pressed': String(current.get('state') === preset.id),
      },
      preset.label,
    );
    button.addEventListener('click', () => {
      current.set('state', preset.id);
      render();
    });
    presets.append(button);
  }
  switcher.append(presets);
  const extras = h('div', { class: 'extras' });
  for (const extra of EXTRA) {
    const select = h('select', { id: `x-${extra.name}`, 'aria-label': extra.label });
    for (const [value, label] of extra.options) {
      const option = h('option', { value }, label);
      if ((current.get(extra.name) ?? '') === value) option.selected = true;
      select.append(option);
    }
    select.addEventListener('change', () => {
      if (select.value === '') current.delete(extra.name);
      else current.set(extra.name, select.value);
      render();
    });
    extras.append(h('label', { for: select.id }, extra.label, select));
  }
  switcher.append(
    extras,
    h(
      'p',
      { class: 'hint' },
      'Links below keep this state. Entries that need a particular state set it themselves.',
    ),
  );
  app.append(switcher);

  const nav = h('nav', { class: 'toc', 'aria-label': 'Sections' });
  for (const group of GROUPS)
    nav.append(h('a', { href: `#g-${group.id}` }, group.title.replace(/ \(.*\)/, '')));
  app.append(nav);

  for (const group of GROUPS) {
    const section = h('section', { id: `g-${group.id}` }, h('h2', {}, group.title));
    if (group.blurb) section.append(h('p', { class: 'blurb' }, group.blurb));
    const list = h('ul', { class: 'cards' });
    for (const entry of group.entries) {
      const href = hrefFor(entry, current);
      const link = h(
        'a',
        { href, ...(entry.external ? { target: '_blank', rel: 'noopener' } : {}) },
        entry.title,
      );
      const item = h('li', {}, link);
      if (entry.note) item.append(h('span', { class: 'note' }, entry.note));
      item.append(
        h(
          'code',
          {},
          entry.external ?? href.replace(/^\/screens\//, '').replace(/^([^?#]*).*$/, '$1'),
        ),
      );
      list.append(item);
    }
    section.append(list);
    app.append(section);
  }

  app.append(
    h(
      'footer',
      {},
      h(
        'p',
        {},
        'Reference: ',
        h('code', {}, 'preview/env.ts'),
        ' lists every query parameter (state, account, key, library, site, disclosure, ai, api, signin, latency, fail, nobg, idb, inject, pdf, do ...). ',
        h('code', {}, 'preview/steps.ts'),
        ' documents the scripted steps.',
      ),
    ),
  );
}

(window as unknown as { __catalog: unknown }).__catalog = {
  entries: GROUPS.flatMap((group) =>
    group.entries.map((entry) => ({
      ...entry,
      group: group.id,
      href: hrefFor(entry, new URLSearchParams()),
    })),
  ),
};
render();
