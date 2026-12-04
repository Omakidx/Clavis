/**
 * PREVIEW-ONLY stand-in for `wxt/browser` (aliased in preview/vite.config.ts; never part of the
 * extension build). It implements the slice of the extension APIs that Clavis's pages, content UI
 * and background use, entirely in the page:
 *
 *  - storage.local / storage.session: memory (seeded by preview/boot.ts).
 *  - runtime.sendMessage: delivered to the listeners the REAL background registered in this page
 *    (lib/router), with a sender built like Chrome builds it for the screen being previewed, so
 *    the router's sender rules (`pages: [options, popup, ...]`) are exercised for real. A message
 *    no background listener claims is a background broadcast and goes to the page's own listeners.
 *  - tabs.sendMessage: background -> page (content script or extension page).
 *  - scripting.executeScript: "injects" the packaged UI by running the real entrypoint module.
 *  - tabs.create / runtime.openOptionsPage: open the matching preview screen.
 *  - permissions, contextMenus, alarms, identity, tts, sidePanel, i18n: small fakes.
 */
import type { browser as RealBrowser } from 'wxt/browser';
import { failure } from '../../lib/router/replies';
import { scenario, scenarioQuery } from '../env';

type Listener = (message: unknown, sender: unknown, sendResponse: (r?: unknown) => void) => unknown;

export const EXTENSION_ID = 'clavis-preview';
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const TAB_ID = 7;

// -- Globals WXT auto-imports into entrypoints (observer.ts uses `browser`, `defineUnlistedScript`).
const g = globalThis as Record<string, unknown>;
g['defineUnlistedScript'] = (definition: unknown) => definition;
// The toolbar and card live in a CLOSED shadow root in the extension (the page cannot reach them).
// In the preview they are opened, so an element picker or the devtools can select what is inside.
const attachShadow = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (init: ShadowRootInit) {
  return attachShadow.call(this, { ...init, mode: 'open' });
};
// Clavis ignores events a script made (`event.isTrusted` is false): a web page must not be able to
// press its buttons (lib/selection/trust.ts). The scripted steps of the preview (?do=click:...) are
// the preview's own "user", so while one runs, listeners see its events as trusted. Installed only
// when the URL asks for scripted steps; a real mouse click is never touched.
let scriptedInput = false;
export function asUser<T>(run: () => T): T {
  scriptedInput = true;
  try {
    return run();
  } finally {
    scriptedInput = false;
  }
}
if (new URLSearchParams(location.search).has('do')) {
  const wrappers = new WeakMap<object, EventListener>();
  const wrap = (
    listener: EventListenerOrEventListenerObject,
  ): EventListenerOrEventListenerObject => {
    if (typeof listener !== 'function') return listener;
    let wrapper = wrappers.get(listener);
    if (wrapper === undefined) {
      wrapper = function (this: unknown, event: Event) {
        if (!scriptedInput) return listener.call(this, event);
        const trusted = new Proxy(event, {
          get(target, prop) {
            if (prop === 'isTrusted') return true;
            const value = Reflect.get(target, prop, target) as unknown;
            return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
          },
        });
        return listener.call(this, trusted);
      };
      wrappers.set(listener, wrapper);
    }
    return wrapper;
  };
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    return add.call(this, type, listener === null ? listener : wrap(listener), options);
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    return remove.call(this, type, listener === null ? listener : wrap(listener), options);
  };
}
g['defineBackground'] = (main: unknown) => ({ main });

// -- Where this page "is".
export type PageKind = 'extension' | 'content';
let page: { screen: string; kind: PageKind } = { screen: 'options', kind: 'extension' };
export function setPage(screen: string, kind: PageKind): void {
  page = { screen, kind };
}
const documentId = crypto.randomUUID().replace(/-/g, '').toUpperCase();

export const fakeUrl = (path: string): string =>
  `${EXTENSION_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;

/** `chrome-extension://clavis-preview/options.html#x` -> `/screens/options.html?<scenario>#x`. */
export function previewUrlFor(url: string): string | null {
  if (url.startsWith(EXTENSION_ORIGIN)) {
    const parsed = new URL(url);
    const name = parsed.pathname.replace(/^\//, '').replace(/\.html$/, '');
    const search = new URLSearchParams(parsed.search);
    for (const [key, value] of new URLSearchParams(scenarioQuery())) {
      if (!search.has(key)) search.set(key, value);
    }
    const query = search.toString();
    return `/screens/${name}.html${query === '' ? '' : `?${query}`}${parsed.hash}`;
  }
  if (/^https?:/.test(url)) return url;
  return null;
}

function senderForPage(): Record<string, unknown> {
  if (page.kind === 'content') {
    const url = location.href;
    return {
      id: EXTENSION_ID,
      url,
      origin: location.origin,
      frameId: 0,
      documentId,
      tab: { id: TAB_ID, url, title: document.title, incognito: false },
    };
  }
  const url = fakeUrl(`/${page.screen}.html${location.search}`);
  // The real popup and side panel have no tab and no frame id; the other pages open in a tab.
  if (page.screen === 'popup' || page.screen === 'sidepanel') {
    return { id: EXTENSION_ID, url, origin: EXTENSION_ORIGIN };
  }
  return {
    id: EXTENSION_ID,
    url,
    origin: EXTENSION_ORIGIN,
    frameId: 0,
    documentId,
    tab: { id: 1, url, title: document.title, incognito: false },
  };
}

const backgroundSender = () => ({
  id: EXTENSION_ID,
  url: fakeUrl('/background.js'),
  origin: EXTENSION_ORIGIN,
});

// -- Events.
function makeEvent<Fn extends (...args: never[]) => unknown>() {
  const listeners = new Set<Fn>();
  return {
    addListener: (fn: Fn) => void listeners.add(fn),
    removeListener: (fn: Fn) => void listeners.delete(fn),
    hasListener: (fn: Fn) => listeners.has(fn),
    hasListeners: () => listeners.size > 0,
    fire: (...args: Parameters<Fn>) => {
      for (const fn of [...listeners]) {
        try {
          void fn(...args);
        } catch (error) {
          console.error('preview: event listener threw', error);
        }
      }
    },
  };
}

// -- runtime.onMessage with a background side and a page side.
let registeringBackground = false;
export function runAsBackground<T>(fn: () => T): T {
  registeringBackground = true;
  try {
    return fn();
  } finally {
    registeringBackground = false;
  }
}
const backgroundListeners = new Set<Listener>();
const pageListeners = new Set<Listener>();
const onMessage = {
  addListener: (fn: Listener) =>
    void (registeringBackground ? backgroundListeners : pageListeners).add(fn),
  removeListener: (fn: Listener) => {
    backgroundListeners.delete(fn);
    pageListeners.delete(fn);
  },
  hasListener: (fn: Listener) => backgroundListeners.has(fn) || pageListeners.has(fn),
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function deliver(
  listeners: Set<Listener>,
  message: unknown,
  sender: unknown,
): Promise<{ claimed: boolean; reply?: unknown }> {
  for (const listener of [...listeners]) {
    let respond: (value?: unknown) => void = () => undefined;
    let answered = false;
    const response = new Promise<unknown>((resolve) => {
      respond = (value) => {
        answered = true;
        resolve(value);
      };
    });
    let result: unknown;
    try {
      result = listener(structuredClone(message), sender, respond);
    } catch (error) {
      console.error('preview: message listener threw', error);
      continue;
    }
    if (result === true) return { claimed: true, reply: await response };
    if (result instanceof Promise) return { claimed: true, reply: await result };
    if (answered) return { claimed: true, reply: await response };
  }
  return { claimed: false };
}

const typeOf = (message: unknown): string | undefined =>
  typeof message === 'object' && message !== null
    ? ((message as { type?: unknown }).type as string | undefined)
    : undefined;

/** Hand-offs of the side panel opened from a card, so the panel page (a separate page load here) can show them. */
const PANEL_STASH = 'clavis-preview.panel-handoff';

async function sendMessage(message: unknown): Promise<unknown> {
  if (typeOf(message) === 'OPEN_SIDE_PANEL') {
    try {
      sessionStorage.setItem(
        PANEL_STASH,
        JSON.stringify((message as { handoff: unknown }).handoff),
      );
      localStorage.setItem(PANEL_STASH, JSON.stringify((message as { handoff: unknown }).handoff));
    } catch {
      // Storage may be blocked; the panel then shows its empty state.
    }
  }
  if (scenario.latency > 0) await wait(scenario.latency);
  if (scenario.nobg) return undefined;
  const type = typeOf(message);
  const forced = type === undefined ? undefined : scenario.fail.get(type);
  if (forced !== undefined) {
    return failure(forced as Parameters<typeof failure>[0]);
  }
  const fromBackground = await deliver(backgroundListeners, message, senderForPage());
  if (fromBackground.claimed) return fromBackground.reply;
  // Nobody in the background claimed it: this is a background broadcast (e.g. SIDE_PANEL_UPDATED).
  return (await deliver(pageListeners, message, backgroundSender())).reply;
}

/** Test/preview hook: send as if from another page kind (used to seed the side panel). */
export async function sendAs(sender: Record<string, unknown>, message: unknown): Promise<unknown> {
  return (await deliver(backgroundListeners, message, sender)).reply;
}
export const contentSender = (): Record<string, unknown> => ({
  id: EXTENSION_ID,
  url: 'https://example.com/blog/reading-notes',
  origin: 'https://example.com',
  frameId: 0,
  documentId,
  tab: {
    id: TAB_ID,
    url: 'https://example.com/blog/reading-notes',
    title: 'Reading notes',
    incognito: false,
  },
});

// -- storage.
function makeArea() {
  const data = new Map<string, unknown>();
  const changed = makeEvent<(changes: Record<string, unknown>) => void>();
  const keysOf = (keys: unknown): string[] | null => {
    if (keys === null || keys === undefined) return null;
    if (typeof keys === 'string') return [keys];
    if (Array.isArray(keys)) return keys as string[];
    return Object.keys(keys as object);
  };
  return {
    async get(keys?: unknown) {
      const wanted = keysOf(keys) ?? [...data.keys()];
      const out: Record<string, unknown> = {};
      if (keys !== null && typeof keys === 'object' && !Array.isArray(keys)) {
        Object.assign(out, structuredClone(keys));
      }
      for (const key of wanted) if (data.has(key)) out[key] = structuredClone(data.get(key));
      return out;
    },
    async set(items: Record<string, unknown>) {
      const changes: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: data.get(key), newValue: structuredClone(value) };
        data.set(key, structuredClone(value));
      }
      changed.fire(changes);
    },
    async remove(keys: string | string[]) {
      for (const key of Array.isArray(keys) ? keys : [keys]) data.delete(key);
    },
    async clear() {
      data.clear();
    },
    async getBytesInUse() {
      return JSON.stringify([...data.entries()]).length;
    },
    async setAccessLevel() {
      return undefined;
    },
    onChanged: changed,
  };
}

// -- permissions.
let siteGranted = scenario.site === 'on';
const permissionsAdded = makeEvent<(p: unknown) => void>();
const permissionsRemoved = makeEvent<(p: unknown) => void>();
const SITE_ORIGINS = { origins: ['http://*/*', 'https://*/*'] };
const permissions = {
  async contains(query: { origins?: string[] }) {
    if (query.origins === undefined || query.origins.length === 0) return true;
    return query.origins.every((origin) => origin.includes('groq.com') || siteGranted);
  },
  async request() {
    if (scenario.perm === 'pending') return new Promise<boolean>(() => undefined);
    if (scenario.perm === 'denied') return false;
    if (scenario.perm === 'error') throw new Error('This request must come from a user gesture.');
    const before = siteGranted;
    siteGranted = true;
    if (!before) permissionsAdded.fire(SITE_ORIGINS);
    return true;
  },
  async remove() {
    const before = siteGranted;
    siteGranted = false;
    if (before) permissionsRemoved.fire(SITE_ORIGINS);
    return true;
  },
  async getAll() {
    return { origins: siteGranted ? SITE_ORIGINS.origins : [], permissions: ['storage'] };
  },
  onAdded: permissionsAdded,
  onRemoved: permissionsRemoved,
};

// -- scripting (content-script registration is bookkeeping; executeScript runs the real modules).
const registered = new Map<string, Record<string, unknown>>();
const MODULES: Record<string, () => Promise<{ default: { main(): unknown } }>> = {
  'observer.js': () => import('../../entrypoints/observer.ts') as never,
  'toolbar.js': () => import('../../entrypoints/toolbar.ts') as never,
  'explain-card.js': () => import('../../entrypoints/explain-card.ts') as never,
};
const scripting = {
  async registerContentScripts(scripts: { id: string }[]) {
    for (const script of scripts) registered.set(script.id, script);
  },
  async unregisterContentScripts(filter?: { ids?: string[] }) {
    for (const id of filter?.ids ?? [...registered.keys()]) registered.delete(id);
  },
  async updateContentScripts(scripts: { id: string }[]) {
    for (const script of scripts)
      registered.set(script.id, { ...registered.get(script.id), ...script });
  },
  async getRegisteredContentScripts(filter?: { ids?: string[] }) {
    return [...registered.values()].filter(
      (s) => !filter?.ids || filter.ids.includes(s.id as string),
    );
  },
  async executeScript(details: {
    files?: string[];
    target: { tabId: number; frameIds?: number[] };
  }) {
    if (scenario.inject === 'noaccess')
      throw new Error(
        'Cannot access contents of the page. Extension manifest must request permission to access the respective host.',
      );
    if (scenario.inject === 'fail') throw new Error('The tab was closed.');
    if (page.kind === 'content') {
      for (const file of details.files ?? []) {
        const load = MODULES[file.replace(/^\//, '')];
        if (load !== undefined) (await load()).default.main();
      }
    }
    return [{ frameId: 0, result: undefined }];
  },
};

// -- tabs.
const ACTIVE_TABS = {
  web: { url: 'https://example.com/blog/reading-notes', title: 'Reading notes' },
  pdf: {
    url: 'https://example.com/files/attention-and-memory.pdf',
    title: 'attention-and-memory.pdf',
  },
  restricted: { url: 'chrome://extensions/', title: 'Extensions' },
} as const;

function openUrl(url: string): void {
  const target = previewUrlFor(url);
  if (target === null) {
    console.warn('[preview] would open', url);
    return;
  }
  if (!window.open(target, '_blank')) location.assign(target);
}

const tabs = {
  async create(properties: { url?: string }) {
    if (properties.url !== undefined) openUrl(properties.url);
    return { id: 100 + Math.floor(Math.random() * 1000), ...properties };
  },
  async query() {
    if (page.kind === 'content') {
      return [{ id: TAB_ID, active: true, windowId: 1, url: location.href, title: document.title }];
    }
    return [{ id: TAB_ID, active: true, windowId: 1, ...ACTIVE_TABS[scenario.tab] }];
  },
  async sendMessage(_tabId: number, message: unknown) {
    const { claimed, reply } = await deliver(pageListeners, message, backgroundSender());
    if (claimed) return reply;
    // The popup's "Explain on this page" asks the page to show its toolbar; a page with nothing selected says so.
    if ((message as { type?: string })?.type === 'CLAVIS_OPEN_SELECTION')
      return { ok: true, shown: false };
    return undefined;
  },
  onUpdated: makeEvent<(tabId: number, info: unknown) => void>(),
  onRemoved: makeEvent<(tabId: number) => void>(),
};

// -- identity (a fake Google that approves at once).
const identity = {
  getRedirectURL: () => 'https://clavis-preview.chromiumapp.org/',
  async launchWebAuthFlow(details: { url: string }) {
    await wait(scenario.signin === 'slow' ? 60_000 : 700);
    if (scenario.signin === 'cancel') throw new Error('The user did not approve access.');
    if (scenario.signin === 'fail') throw new Error('Authorization page could not be loaded.');
    const state = new URL(details.url).searchParams.get('state') ?? '';
    return `https://clavis-preview.chromiumapp.org/?code=preview-code&state=${encodeURIComponent(state)}`;
  },
};

// -- tts: a few voices, and a "speech" that takes time proportional to the text.
const VOICES = [
  {
    voiceName: 'Preview English (US)',
    lang: 'en-US',
    remote: false,
    eventTypes: ['start', 'end', 'error', 'interrupted', 'cancelled'],
  },
  {
    voiceName: 'Preview English (UK)',
    lang: 'en-GB',
    remote: false,
    eventTypes: ['start', 'end', 'error', 'interrupted', 'cancelled'],
  },
  {
    voiceName: 'Preview Spanish',
    lang: 'es-ES',
    remote: false,
    eventTypes: ['start', 'end', 'error', 'interrupted', 'cancelled'],
  },
  {
    voiceName: 'Preview French',
    lang: 'fr-FR',
    remote: true,
    eventTypes: ['start', 'end', 'error', 'interrupted', 'cancelled'],
  },
];
let speakTimer: ReturnType<typeof setTimeout> | undefined;
let speakEnd: (() => void) | undefined;
const tts = {
  async getVoices() {
    return scenario.voices === 'none' ? [] : VOICES;
  },
  async speak(text: string, options: { onEvent: (e: { type: string }) => void }) {
    speakEnd?.();
    options.onEvent({ type: 'start' });
    speakEnd = () => {
      clearTimeout(speakTimer);
      options.onEvent({ type: 'interrupted' });
      speakEnd = undefined;
    };
    speakTimer = setTimeout(
      () => {
        speakEnd = undefined;
        options.onEvent({ type: 'end' });
      },
      Math.min(Math.max(text.length * 45, 800), 6000),
    );
  },
  stop() {
    speakEnd?.();
  },
  onVoicesChanged: makeEvent<() => void>(),
};

// -- i18n (the real English catalog, `$NAME$` placeholders included).
type Entry = { message: string; placeholders?: Record<string, { content: string }> };
// The real English catalog, read from the public folder like Chrome reads it from the extension.
const catalog = (await (await fetch('/_locales/en/messages.json')).json()) as Record<string, Entry>;
const i18n = {
  getUILanguage: () => 'en',
  getMessage(key: string, substitutions?: string | string[]): string {
    const entry = catalog[key];
    if (entry === undefined) return '';
    const subs =
      substitutions === undefined
        ? []
        : Array.isArray(substitutions)
          ? substitutions
          : [substitutions];
    return entry.message.replace(/\$([A-Z0-9_]+)\$/gi, (_m, name: string) => {
      const content =
        entry.placeholders?.[name.toLowerCase()]?.content ?? entry.placeholders?.[name]?.content;
      const index = Number(/^\$(\d)$/.exec(content ?? '')?.[1] ?? 0) - 1;
      return subs[index] ?? '';
    });
  },
};

const runtime = {
  id: EXTENSION_ID,
  lastError: undefined,
  getURL: (path: string) => fakeUrl(path),
  getManifest: () => ({ version: '1.1.0', name: 'Clavis' }),
  getPlatformInfo: async () => ({ os: 'linux', arch: 'x86-64' }),
  openOptionsPage: async () => openUrl(fakeUrl('/options.html')),
  sendMessage,
  onMessage,
  onStartup: makeEvent<() => void>(),
  onInstalled: makeEvent<(details: { reason: string }) => void>(),
};

const local = makeArea();
const session = makeArea();

const contextMenus = {
  async removeAll() {},
  create(_properties: unknown, callback?: () => void) {
    callback?.();
  },
  onClicked: makeEvent<(info: unknown, tab: unknown) => void>(),
};

const alarmsEvent = makeEvent<(alarm: { name: string }) => void>();
const alarms = {
  async create() {},
  async get() {
    return undefined;
  },
  async clear() {
    return true;
  },
  onAlarm: alarmsEvent,
};

const sidePanel = {
  async setOptions() {},
  async open({ tabId }: { tabId: number }) {
    // The real panel is a separate browser surface; here it is another preview page.
    if (page.kind === 'content') openUrl(fakeUrl(`/sidepanel.html?tab=${tabId}&panel=stash`));
  },
  async setPanelBehavior() {},
};

const known = {
  runtime,
  storage: { local, session, onChanged: local.onChanged },
  permissions,
  scripting,
  tabs,
  identity,
  tts,
  i18n,
  contextMenus,
  alarms,
  commands: { onCommand: makeEvent<(command: string, tab: unknown) => void>() },
  sidePanel,
};

/** Unknown APIs fail soft (a logged no-op) so a missing stand-in never takes a screen down. */
function soft(name: string): unknown {
  return new Proxy(function () {}, {
    get: (_t, prop) => (prop === 'then' ? undefined : soft(`${name}.${String(prop)}`)),
    apply: () => {
      console.warn(`[preview] browser.${name}() is not implemented in the preview`);
      return Promise.resolve(undefined);
    },
  });
}

export const browser = new Proxy(known as Record<string, unknown>, {
  get: (target, prop) => (prop in target ? target[prop as string] : soft(String(prop))),
}) as unknown as typeof RealBrowser;

g['browser'] = browser;

/** A sender for one of our extension pages (used by the boot code to talk to the background as that page). */
export function extensionSender(screen: string): Record<string, unknown> {
  const url = fakeUrl(`/${screen}.html`);
  if (screen === 'popup' || screen === 'sidepanel')
    return { id: EXTENSION_ID, url, origin: EXTENSION_ORIGIN };
  return {
    id: EXTENSION_ID,
    url,
    origin: EXTENSION_ORIGIN,
    frameId: 0,
    tab: { id: 1, url, title: 'Clavis' },
  };
}
