/**
 * Scripted interaction for the preview: `?do=step~step~...` runs after the page has mounted, so a
 * URL can open a dialog, switch a tab or fill a field. Steps (text matches the accessible name or
 * visible text, case-insensitive, exact matches first; open shadow roots are searched too):
 *
 *   click:<text>[@N]        click the (N-th) matching button, link, tab, summary, checkbox or label
 *   clicksel:<css>          click the first element matching a CSS selector
 *   type:<label>=<value>    fill the input/textarea whose label, placeholder or name matches
 *   pick:<label>=<option>   choose an option (by text) in the select whose label matches
 *   select:<text>           select that text in the page (a word in an article or a PDF's text layer)
 *   toolbar[:explain]       ask the content script for its toolbar on the current selection
 *   notice                 show the toolbar's "cannot read this frame" notice
 *   key:<Key>               press a key on the focused element (Escape, Enter, ...)
 *   wait:<ms>
 */
import { asUser, browser } from './shims/browser';
import { openSelectionMessage, showNoticeMessage } from '../lib/site-access/messages';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function* walk(root: ParentNode): Generator<Element> {
  for (const element of root.querySelectorAll('*')) {
    yield element;
    if (element.shadowRoot) yield* walk(element.shadowRoot);
  }
}

const CLICKABLE =
  'button, a[href], [role=tab], [role=button], [role=menuitem], summary, label, input[type=checkbox], input[type=radio], [role=option], li[tabindex], [tabindex="0"]';

function nameOf(element: Element): string {
  const aria = element.getAttribute('aria-label');
  if (aria) return aria.trim();
  return (
    (element.textContent ?? '').replace(/\s+/g, ' ').trim() ||
    ((element as HTMLInputElement).value ?? '')
  );
}

function visible(element: Element): boolean {
  return (element as HTMLElement).getClientRects().length > 0;
}

/** `text` or `text@N` (the N-th match, from 1): "Clear all data@2" is the confirm button of that dialog. */
function find(spec: string, selector = CLICKABLE): Element | null {
  const at = /^(.*)@(\d+)$/.exec(spec);
  const wanted = (at?.[1] ?? spec).toLowerCase();
  const index = at === null ? 0 : Number(at[2]) - 1;
  const candidates = [...walk(document)].filter((el) => el.matches(selector) && visible(el));
  const exact = candidates.filter((el) => nameOf(el).toLowerCase() === wanted);
  if (exact.length > index) return exact[index] ?? null;
  const partial = candidates.filter((el) => nameOf(el).toLowerCase().includes(wanted));
  return partial[index] ?? null;
}

async function until<T>(get: () => T | null, what: string, timeout = 6000): Promise<T> {
  const end = Date.now() + timeout;
  for (;;) {
    const value = get();
    if (value !== null) return value;
    if (Date.now() > end) throw new Error(`preview step: ${what} not found`);
    await wait(120);
  }
}

function setValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findField(label: string): HTMLInputElement | HTMLTextAreaElement | null {
  const wanted = label.toLowerCase();
  const fields = [...walk(document)].filter(
    (el): el is HTMLInputElement | HTMLTextAreaElement =>
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && visible(el),
  );
  return (
    fields.find((el) => {
      const labelled = [...(el.labels ?? [])]
        .map((l) => (l.textContent ?? '').toLowerCase())
        .join(' ');
      return [
        labelled,
        (el.getAttribute('aria-label') ?? '').toLowerCase(),
        el.placeholder.toLowerCase(),
        el.name.toLowerCase(),
      ].some((candidate) => candidate.includes(wanted));
    }) ?? null
  );
}

function selectText(text: string): boolean {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = (node.nodeValue ?? '').indexOf(text);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + text.length);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return true;
  }
  return false;
}

/** A click as the user would make it (the extension's own UI ignores clicks it cannot trust). */
function press(element: Element): void {
  asUser(() =>
    element.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        composed: true,
        detail: 1,
        view: window,
      }),
    ),
  );
}

async function run(step: string): Promise<void> {
  const colon = step.indexOf(':');
  const name = colon < 0 ? step : step.slice(0, colon);
  const arg = colon < 0 ? '' : step.slice(colon + 1);
  switch (name) {
    case 'click': {
      const element = await until(() => find(arg), `"${arg}"`);
      press(element);
      break;
    }
    case 'clicksel': {
      const element = await until(
        () => [...walk(document)].find((el) => el.matches(arg)) ?? null,
        arg,
      );
      press(element);
      break;
    }
    case 'type': {
      const eq = arg.indexOf('=');
      const field = await until(() => findField(arg.slice(0, eq)), `field "${arg.slice(0, eq)}"`);
      setValue(field, arg.slice(eq + 1));
      break;
    }
    case 'pick': {
      const eq = arg.indexOf('=');
      const wanted = arg.slice(0, eq).toLowerCase();
      const choice = arg.slice(eq + 1).toLowerCase();
      const field = await until(
        () =>
          [...walk(document)].find(
            (el): el is HTMLSelectElement =>
              el instanceof HTMLSelectElement &&
              visible(el) &&
              [...(el.labels ?? [])].some((l) =>
                (l.textContent ?? '').toLowerCase().includes(wanted),
              ),
          ) ?? null,
        `select "${arg.slice(0, eq)}"`,
      );
      const option = [...field.options].find((o) => (o.textContent ?? '').toLowerCase() === choice);
      if (option === undefined) throw new Error(`no option "${arg.slice(eq + 1)}"`);
      field.value = option.value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
      break;
    }
    case 'select':
      await until(() => (selectText(arg) ? true : null), `text "${arg}"`);
      break;
    case 'toolbar':
      await browser.tabs.sendMessage(
        7,
        openSelectionMessage(arg === 'explain' ? { explain: true } : {}),
      );
      break;
    case 'notice':
      await browser.tabs.sendMessage(7, showNoticeMessage('frame-no-access'));
      break;
    case 'key':
      asUser(() =>
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent('keydown', { key: arg, bubbles: true, composed: true }),
        ),
      );
      break;
    case 'wait':
      await wait(Number(arg) || 0);
      break;
    default:
      console.warn(`[preview] unknown step "${step}"`);
  }
}

export async function runSteps(): Promise<void> {
  const raw = new URLSearchParams(location.search).get('do');
  if (raw === null || raw === '') return;
  await wait(900);
  for (const step of raw.split('~')) {
    try {
      await run(step);
    } catch (error) {
      console.warn(String(error));
      return;
    }
    await wait(350);
  }
}
