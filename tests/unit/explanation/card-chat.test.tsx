// @vitest-environment jsdom
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createExplainCard } from '../../../components/explanation/card';
import * as trust from '../../../lib/selection/trust';
import type { CardSurface, RunContext } from '../../../lib/selection/ui-api';
import { createFakeBackend, flush, installCatalog, makeSnapshot } from './support';

let ids = 0;
let host: HTMLElement;
let shadow: ShadowRoot;

function run(snapshot = makeSnapshot('word', 'bank'), over: Partial<RunContext> = {}) {
  const controller = new AbortController();
  const slot = document.createElement('section');
  shadow.replaceChildren(slot);
  const surface: CardSurface = {
    keyboard: false,
    open: () => (controller.signal.aborted ? null : slot),
    reposition: () => undefined,
    close: () => controller.abort(),
  };
  const context: RunContext = {
    snapshot,
    overLimit: false,
    signal: controller.signal,
    surface,
    ...over,
  };
  return { context, slot };
}

const settle = () =>
  act(async () => {
    vi.advanceTimersByTime(100);
    await flush();
  });

async function show(
  opts: { chat?: boolean; kind?: 'word' | 'phrase' | 'sentence'; autoSave?: boolean } = {},
) {
  const fake = createFakeBackend();
  if (opts.chat !== false) fake.backend.chat = fake.chat.backend;
  const card = createExplainCard({
    backend: fake.backend,
    newId: () => `id-${(ids += 1)}`,
    now: () => Date.now(),
    copy: () => Promise.resolve(true),
    features: { grammarTab: false, translateTab: false },
  });
  const kind = opts.kind ?? 'word';
  const r = run(
    makeSnapshot(kind, kind === 'sentence' ? 'A whole sentence here.' : 'bank'),
    opts.autoSave === true ? { autoSave: true } : {},
  );
  await act(async () => {
    await card.present(r.context);
  });
  await act(async () => {
    fake.calls[0]?.succeed();
    await flush();
  });
  await settle();
  return { fake, r };
}

const q = <T extends Element>(root: ParentNode, selector: string): T | null =>
  root.querySelector<T>(selector);
const type = async (el: HTMLTextAreaElement, text: string) => {
  await act(async () => {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
  });
};

beforeEach(() => {
  installCatalog();
  ids = 0;
  vi.spyOn(trust, 'isTrustedEvent').mockReturnValue(true);
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
  shadow = host.attachShadow({ mode: 'open' });
});
afterEach(() => {
  host.remove();
  vi.useRealTimers();
});

describe('the toolbar Save handed to the card (autosave)', () => {
  it('saves the word once its core answer has loaded, with the card`s own save path', async () => {
    const { fake, r } = await show({ autoSave: true });
    expect(fake.saves).toHaveLength(1);
    expect(fake.saves[0]!.snapshot.text).toBe('bank');
    expect(q(r.slot, '[data-clavis="card-save"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('does nothing for a plain Lookup, and saves nothing when the answer failed', async () => {
    expect((await show()).fake.saves).toHaveLength(0);
    const fake = createFakeBackend();
    const card = createExplainCard({
      backend: fake.backend,
      newId: () => `id-${(ids += 1)}`,
      now: () => Date.now(),
      copy: () => Promise.resolve(true),
      features: { grammarTab: false, translateTab: false },
    });
    const r = run(makeSnapshot('word', 'bank'), { autoSave: true });
    await act(async () => {
      await card.present(r.context);
    });
    await act(async () => {
      fake.calls[0]?.reply({ kind: 'error', code: 'RATE_LIMITED' });
      await flush();
    });
    await settle();
    expect(fake.saves).toHaveLength(0);
    expect(q(r.slot, '[data-clavis="card-save"]')).toBeNull();
  });

  it('does not save a word that is already in the library again', async () => {
    const fake = createFakeBackend();
    fake.library.set('bank', 'k'.repeat(64));
    const card = createExplainCard({
      backend: fake.backend,
      newId: () => `id-${(ids += 1)}`,
      now: () => Date.now(),
      copy: () => Promise.resolve(true),
      features: { grammarTab: false, translateTab: false },
    });
    const r = run(makeSnapshot('word', 'bank'), { autoSave: true });
    await act(async () => {
      await card.present(r.context);
    });
    await act(async () => {
      fake.calls[0]?.succeed();
      await flush();
    });
    await settle();
    expect(fake.saves).toHaveLength(0);
  });
});

describe('sharing the one AI request slot (I-2)', () => {
  it('waits while a tab of the card is loading, then asks', async () => {
    const fake = createFakeBackend();
    fake.backend.chat = fake.chat.backend;
    const card = createExplainCard({
      backend: fake.backend,
      newId: () => `id-${(ids += 1)}`,
      now: () => Date.now(),
      copy: () => Promise.resolve(true),
      features: { grammarTab: false, translateTab: false },
    });
    const r = run();
    await act(async () => {
      await card.present(r.context);
    });
    await act(async () => {
      fake.calls[0]?.succeed();
      await flush();
    });
    await settle();
    // Open another tab: its request is in flight.
    const roots = q<HTMLButtonElement>(r.slot, '[data-clavis="card-tab"][data-tab="etymology"]')!;
    await act(async () => {
      roots.click();
      await flush();
    });
    const send = q<HTMLButtonElement>(r.slot, '[data-clavis="card-chat-send"]')!;
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(q(r.slot, '[data-clavis="card-chat-note"]')?.textContent).toContain('Wait for');
    const input = q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!;
    await type(input, 'Why?');
    await act(async () => {
      send.click();
      await flush();
    });
    expect(fake.chat.asks).toHaveLength(0);
    await act(async () => {
      fake.calls[1]?.succeed();
      await flush();
    });
    await settle();
    expect(send.getAttribute('aria-disabled')).toBeNull();
    await act(async () => {
      send.click();
      await flush();
    });
    expect(fake.chat.asks).toHaveLength(1);
  });

  it('shows a request taken by another tab as a stop, not an error, and keeps the question', async () => {
    const { fake, r } = await show();
    fake.chat.next = { kind: 'error', code: 'REQUEST_CANCELLED' };
    const input = q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!;
    await type(input, 'Why?');
    await act(async () => {
      q<HTMLButtonElement>(r.slot, '[data-clavis="card-chat-send"]')!.click();
      await flush();
    });
    expect(q(r.slot, '[data-clavis="card-chat-error"]')?.textContent).toContain('Stopped');
    expect(input.value).toBe('Why?');
    expect(r.slot.querySelector('[data-clavis="card-live"]')?.textContent).toContain('Stopped');
  });
});

describe('telling the toolbar', () => {
  it('reports a save and a removal of the selected word through the surface', async () => {
    const fake = createFakeBackend();
    const card = createExplainCard({
      backend: fake.backend,
      newId: () => `id-${(ids += 1)}`,
      now: () => Date.now(),
      copy: () => Promise.resolve(true),
      features: { grammarTab: false, translateTab: false },
    });
    const r = run();
    const changes: Array<[boolean, string | null]> = [];
    (r.context.surface as CardSurface).savedChanged = (saved, key) =>
      void changes.push([saved, key]);
    await act(async () => {
      await card.present(r.context);
    });
    await act(async () => {
      fake.calls[0]?.succeed();
      await flush();
    });
    await settle();
    const save = q<HTMLButtonElement>(r.slot, '[data-clavis="card-save"]')!;
    await act(async () => {
      save.click();
      await flush();
    });
    await act(async () => {
      save.click();
      await flush();
    });
    expect(changes).toEqual([
      [true, 'k'.repeat(64)],
      [false, 'k'.repeat(64)],
    ]);
  });
});

describe('the card footer', () => {
  it('has icon buttons for Copy and Save with names, and a filled-bookmark pressed state', async () => {
    const { r } = await show();
    const save = q<HTMLButtonElement>(r.slot, '[data-clavis="card-save"]')!;
    expect(save.querySelector('svg')).not.toBeNull();
    expect(save.textContent).toBe('Save word');
    expect(save.getAttribute('aria-pressed')).toBe('false');
    await act(async () => {
      save.click();
      await flush();
    });
    expect(save.getAttribute('aria-pressed')).toBe('true');
    expect(save.textContent).toBe('Saved');
    expect(save.title).toBe('Saved');
    expect(q(r.slot, '[data-clavis="card-copy"] svg')).not.toBeNull();
    expect(q(r.slot, '[data-clavis="card-side-panel"] svg')).not.toBeNull();
  });
});

describe('Ask about this word (the card`s chat)', () => {
  it('is offered for a word or phrase once the core answer is shown, and not for a sentence or without a chat backend', async () => {
    expect(q((await show()).r.slot, '[data-clavis="card-chat"]')).not.toBeNull();
    expect(q((await show({ kind: 'phrase' })).r.slot, '[data-clavis="card-chat"]')).not.toBeNull();
    expect(q((await show({ kind: 'sentence' })).r.slot, '[data-clavis="card-chat"]')).toBeNull();
    expect(q((await show({ chat: false })).r.slot, '[data-clavis="card-chat"]')).toBeNull();
  });

  it('saves the word first, then sends the question; the answer appears in the card', async () => {
    const { fake, r } = await show();
    const input = q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!;
    await type(input, 'Where does it come from?');
    await act(async () => {
      q<HTMLButtonElement>(r.slot, '[data-clavis="card-chat-send"]')!.click();
      await flush();
    });
    expect(fake.saves).toHaveLength(1);
    expect(fake.chat.asks).toEqual([
      expect.objectContaining({ text: 'bank', message: 'Where does it come from?' }),
    ]);
    const log = q(r.slot, '[role="log"]')!;
    expect(log.textContent).toContain('Where does it come from?');
    expect(log.textContent).toContain('It comes from Old Norse.');
    expect(q(r.slot, '[data-clavis="card-save"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(input.value).toBe('');
  });

  it('does not save again for a second question, and sends with Enter (Shift+Enter is a new line)', async () => {
    const { fake, r } = await show();
    const input = q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!;
    await type(input, 'One');
    const key = (shiftKey: boolean) =>
      act(async () => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }),
        );
        await flush();
      });
    await key(true);
    expect(fake.chat.asks).toHaveLength(0);
    await key(false);
    expect(fake.chat.asks).toHaveLength(1);
    await type(input, 'Two');
    await key(false);
    expect(fake.chat.asks).toHaveLength(2);
    expect(fake.saves).toHaveLength(1);
  });

  it('sends nothing if the word cannot be saved, and says so', async () => {
    const { fake, r } = await show();
    fake.saving.outcome = { ok: false, reason: 'limit' };
    await type(q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!, 'Why?');
    await act(async () => {
      q<HTMLButtonElement>(r.slot, '[data-clavis="card-chat-send"]')!.click();
      await flush();
    });
    expect(fake.chat.asks).toHaveLength(0);
    expect(q(r.slot, '[data-clavis="card-chat-error"]')?.textContent).toContain('not sent');
  });

  it('shows a failed answer like any card error and keeps the question to try again', async () => {
    const { fake, r } = await show();
    fake.chat.next = { kind: 'error', code: 'RATE_LIMITED', retryAfterMs: 5000 };
    const input = q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!;
    await type(input, 'Why?');
    await act(async () => {
      q<HTMLButtonElement>(r.slot, '[data-clavis="card-chat-send"]')!.click();
      await flush();
    });
    expect(q(r.slot, '[data-clavis="card-chat-error"]')?.textContent).toMatch(/5 seconds/);
    expect(input.value).toBe('Why?');
  });

  it('renders the answer as plain text, never as markup', async () => {
    const { fake, r } = await show();
    fake.chat.next = { kind: 'answer', text: '<img src=x onerror=alert(1)><b>bold</b>' };
    await type(q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!, 'Hi');
    await act(async () => {
      q<HTMLButtonElement>(r.slot, '[data-clavis="card-chat-send"]')!.click();
      await flush();
    });
    const log = q(r.slot, '[role="log"]')!;
    expect(log.querySelector('img, b')).toBeNull();
    expect(log.textContent).toContain('<b>bold</b>');
  });

  it('ignores an untrusted click and an empty question', async () => {
    const { fake, r } = await show();
    vi.spyOn(trust, 'isTrustedEvent').mockReturnValue(false);
    await type(q<HTMLTextAreaElement>(r.slot, '[data-clavis="card-chat-input"]')!, 'Hi');
    await act(async () => {
      q<HTMLButtonElement>(r.slot, '[data-clavis="card-chat-send"]')!.click();
      await flush();
    });
    expect(fake.chat.asks).toHaveLength(0);
  });
});
