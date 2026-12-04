import { browser } from 'wxt/browser';
import { MESSAGE_VERSION } from '../config/constants';
import type { SelectionSnapshot } from '../contracts/selection';
import { wordKey } from '../../shared/api-contract/words';
import type { SaveWordOutcome, ToolbarActions } from './ui-api';

/**
 * The content-side half of the toolbar's in-place Save (SAVE_WORD_LOOKUP, GET_WORD_SAVED and
 * UNSAVE_WORD). Plain objects and no zod: this ships inside the observer (budget 18 KB gzip).
 * The background does the look-up (the same core request as Lookup) and the save; the source of
 * the word is derived there from the sender, never sent from here. The "is it saved?" question
 * carries only the word's key (its hash): on a selection alone, no text leaves the page.
 */

export interface WordSaverDeps {
  send(message: unknown): Promise<unknown>;
  newId(): string;
  /** The reader only: which PDF the word is in (null fields when unknown). */
  pdf?(): { fingerprint: string | null; title: string | null } | null;
}

const defaultDeps: WordSaverDeps = {
  send: (message) => browser.runtime.sendMessage(message),
  newId: () => crypto.randomUUID(),
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Failures the card is the place to deal with: the disclosure is owed, or the key is unusable. */
const CARD_CODES: readonly string[] = ['SETUP_REQUIRED', 'INVALID_API_KEY', 'MODEL_UNAVAILABLE'];

/** What a SAVE_WORD_LOOKUP reply means for the button. */
export function interpretSaveReply(reply: unknown): SaveWordOutcome {
  if (isRecord(reply) && reply['ok'] === true) {
    const data = reply['data'];
    if (isRecord(data) && typeof data['wordKey'] === 'string') {
      return { kind: 'saved', wordKey: data['wordKey'] };
    }
    return { kind: 'failed' };
  }
  const error = isRecord(reply) ? reply['error'] : undefined;
  if (isRecord(error) && typeof error['code'] === 'string' && CARD_CODES.includes(error['code'])) {
    return { kind: 'needs-card' };
  }
  return { kind: 'failed' };
}

export function createWordSaver(
  deps: WordSaverDeps = defaultDeps,
): Required<Pick<ToolbarActions, 'saveWord' | 'isWordSaved' | 'unsaveWord'>> {
  const call = async (message: Record<string, unknown>): Promise<unknown> => {
    try {
      return await deps.send({ v: MESSAGE_VERSION, ...message });
    } catch {
      return undefined;
    }
  };
  return {
    async saveWord({ snapshot, signal }: { snapshot: SelectionSnapshot; signal: AbortSignal }) {
      const requestId = deps.newId();
      // The user moved on or closed the toolbar: stop the request that is on its way.
      signal.addEventListener('abort', () => void call({ type: 'AI_CANCEL', requestId }), {
        once: true,
      });
      const pdf = deps.pdf?.() ?? null;
      return interpretSaveReply(
        await call({
          type: 'SAVE_WORD_LOOKUP',
          requestId,
          snapshot,
          ...(pdf === null ? {} : { pdf }),
        }),
      );
    },
    async isWordSaved(text: string) {
      const reply = await call({ type: 'GET_WORD_SAVED', wordKey: await wordKey(text) });
      const data = isRecord(reply) && reply['ok'] === true ? reply['data'] : undefined;
      return isRecord(data) && typeof data['wordKey'] === 'string'
        ? { saved: data['saved'] === true, wordKey: data['wordKey'] }
        : null;
    },
    async unsaveWord(wordKey: string) {
      const reply = await call({ type: 'UNSAVE_WORD', wordKey });
      return isRecord(reply) && reply['ok'] === true;
    },
  };
}
