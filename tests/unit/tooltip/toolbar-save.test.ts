// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { createPreactRenderer } from '../../../components/tooltip/preact-renderer';
import { createToolbar } from '../../../components/tooltip/toolbar';
import * as trust from '../../../lib/selection/trust';
import { captureSelection, type CapturedSelection } from '../../../lib/selection/capture';
import type {
  RunContext,
  SaveWordOutcome,
  ToolbarActions,
  ToolbarHandle,
} from '../../../lib/selection/ui-api';
import { clearSelection, mockRangeRects, selectText, setBody } from '../selection/dom';

let toolbar: ToolbarHandle | undefined;
let roots: ShadowRoot[] = [];
const explained: RunContext[] = [];
const saveCalls: Array<{ text: string; signal: AbortSignal }> = [];
let saveOutcome: () => Promise<SaveWordOutcome> = () =>
  Promise.resolve({ kind: 'saved', wordKey: 'k' });
let savedBefore: { saved: boolean; wordKey: string } | null = null;
const unsaved: string[] = [];

const actions = (omit: Array<keyof ToolbarActions> = []): ToolbarActions => {
  const all: ToolbarActions = {
    explain: (context) => void explained.push(context),
    saveWord: ({ snapshot, signal }) => {
      saveCalls.push({ text: snapshot.text, signal });
      return saveOutcome();
    },
    isWordSaved: () => Promise.resolve(savedBefore),
    unsaveWord: (key) => {
      unsaved.push(key);
      return Promise.resolve(true);
    },
  };
  for (const name of omit) delete all[name];
  return all;
};

const shadow = (): ShadowRoot => roots[0] as ShadowRoot;
const save = (): HTMLButtonElement | null =>
  shadow().querySelector('button[data-action="save"]') as HTMLButtonElement | null;
const capture = (text: string): CapturedSelection => {
  selectText(text);
  return captureSelection() as CapturedSelection;
};
const create = (omit: Array<keyof ToolbarActions> = []): ToolbarHandle => {
  toolbar = createToolbar(createPreactRenderer(), { actions: actions(omit) });
  return toolbar;
};
// A frame (the saved check waits for the first paint) plus the pending promises.
const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(20);
};

beforeEach(() => {
  roots = [];
  explained.length = 0;
  saveCalls.length = 0;
  unsaved.length = 0;
  savedBefore = null;
  saveOutcome = () => Promise.resolve({ kind: 'saved', wordKey: 'k' });
  const attachShadow = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (
    this: Element,
    init: ShadowRootInit,
  ) {
    const root = attachShadow.call(this, init);
    roots.push(root);
    return root;
  });
  vi.spyOn(trust, 'isTrustedEvent').mockReturnValue(true);
  vi.useFakeTimers();
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  vi.spyOn(browser.i18n, 'getMessage').mockImplementation((key: string) => key);
  mockRangeRects([{ left: 300, top: 300, right: 360, bottom: 320, width: 60, height: 20 }]);
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: 800,
  });
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: 600,
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 100 });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 40 });
  setBody('<p>The old bank by the river. Then the old mill stood still.</p>');
});

afterEach(() => {
  toolbar?.destroy();
  toolbar = undefined;
  clearSelection();
  vi.useRealTimers();
});

describe('toolbar Save (in place)', () => {
  it('is offered for a word or phrase, with an accessible name, and not for a sentence or without an explain action', () => {
    create().show(capture('bank'));
    expect(save()?.getAttribute('aria-label')).toBe('cardSave');
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
    toolbar?.hide();
    toolbar?.show(capture('The old bank by the river. Then the old mill stood still.'));
    expect(save()).toBeNull();
    toolbar?.destroy();
    roots = [];
    create(['explain']).show(capture('bank'));
    expect(save()).toBeNull();
  });

  it('saves without opening the card: the bookmark fills at once, nothing says "loading"', async () => {
    let finish!: (outcome: SaveWordOutcome) => void;
    saveOutcome = () => new Promise((resolve) => (finish = resolve));
    create().show(capture('bank'));
    save()?.click();
    await flush();
    expect(save()?.getAttribute('aria-pressed')).toBe('true');
    expect(save()?.getAttribute('aria-busy')).toBeNull();
    expect(save()?.textContent).toBe('cardSaved');
    expect(saveCalls).toHaveLength(1);
    finish({ kind: 'saved', wordKey: 'k1' });
    await flush();
    expect(save()?.getAttribute('aria-pressed')).toBe('true');
    expect(save()?.getAttribute('aria-label')).toBe('cardSaved');
    // Nothing opened the explanation card.
    expect(explained).toHaveLength(0);
    expect(shadow().querySelector('[data-clavis="card-slot"]')).toBeNull();
  });

  it('removes the word when pressed again, like the card`s toggle', async () => {
    create().show(capture('bank'));
    save()?.click();
    await flush();
    save()?.click();
    await flush();
    expect(unsaved).toEqual(['k']);
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('pressed again while the save is still on its way: the request is called off, and a save that won anyway is undone', async () => {
    let finish!: (outcome: SaveWordOutcome) => void;
    saveOutcome = () => new Promise((resolve) => (finish = resolve));
    create().show(capture('bank'));
    save()?.click();
    await flush();
    save()?.click();
    await flush();
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
    expect(saveCalls[0]?.signal.aborted).toBe(true);
    finish({ kind: 'saved', wordKey: 'late' });
    await flush();
    expect(unsaved).toEqual(['late']);
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('shows an already saved word as saved once the toolbar is up (asked after it renders)', async () => {
    savedBefore = { saved: true, wordKey: 'known' };
    create().show(capture('bank'));
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
    await flush();
    expect(save()?.getAttribute('aria-pressed')).toBe('true');
    save()?.click();
    await flush();
    expect(unsaved).toEqual(['known']);
  });

  it('opens the card, which saves once its answer is in, when the disclosure or key needs it', async () => {
    saveOutcome = () => Promise.resolve({ kind: 'needs-card' });
    create().show(capture('bank'));
    save()?.click();
    await flush();
    expect(explained).toHaveLength(1);
    expect(explained[0]?.autoSave).toBe(true);
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('opens the card with autosave where the host cannot save quietly (the PDF reader)', async () => {
    create(['saveWord', 'isWordSaved']).show(capture('bank'));
    save()?.click();
    await flush();
    expect(explained[0]?.autoSave).toBe(true);
  });

  it('shows a short error on the button, no card, then goes back to Save', async () => {
    saveOutcome = () => Promise.resolve({ kind: 'failed' });
    create().show(capture('bank'));
    save()?.click();
    await flush();
    expect(save()?.getAttribute('data-state')).toBe('error');
    expect(save()?.textContent).toBe('toolbarSaveFailed');
    expect(explained).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(4100);
    expect(save()?.getAttribute('data-state')).toBeNull();
    expect(save()?.textContent).toBe('toolbarSave');
  });

  it('stops the request and forgets the result when the selection changes or the toolbar closes', async () => {
    let finish!: (outcome: SaveWordOutcome) => void;
    saveOutcome = () => new Promise((resolve) => (finish = resolve));
    const handle = create();
    handle.show(capture('bank'));
    save()?.click();
    await flush();
    const signal = saveCalls[0]?.signal;
    handle.show(capture('river'));
    expect(signal?.aborted).toBe(true);
    finish({ kind: 'saved', wordKey: 'late' });
    await flush();
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('fills the bookmark when the card saved or removed the same word', async () => {
    create().show(capture('bank'));
    const lookup = shadow().querySelector('button[data-action="explain"]') as HTMLButtonElement;
    lookup.click();
    await flush();
    const surface = explained[0]?.surface;
    surface?.savedChanged?.(true, 'k9');
    await flush();
    expect(save()?.getAttribute('aria-pressed')).toBe('true');
    surface?.savedChanged?.(false, null);
    await flush();
    expect(save()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('is not offered in a frame of another origin than its page (the background refuses it)', () => {
    const top = Object.getOwnPropertyDescriptor(window, 'top');
    Object.defineProperty(window, 'top', {
      configurable: true,
      get: () => ({
        get location(): never {
          throw new DOMException('Blocked a frame', 'SecurityError');
        },
      }),
    });
    try {
      create().show(capture('bank'));
      expect(save()).toBeNull();
    } finally {
      if (top) Object.defineProperty(window, 'top', top);
    }
  });

  it('keeps the arrow-key group: Save sits between Lookup and Speak', () => {
    create().show(capture('bank'));
    const order = Array.from(shadow().querySelectorAll('[role="toolbar"] button'), (b) =>
      b.getAttribute('data-action'),
    );
    expect(order).toEqual(['explain', 'save', 'listen', 'slow']);
  });
});
