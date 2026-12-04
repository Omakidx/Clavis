import { describe, expect, it, vi } from 'vitest';
import { createWordSaver, interpretSaveReply } from '../../../lib/selection/save-word';

const snapshot = { selectionId: 's1', source: 'webpage', kind: 'word', text: 'bank' } as never;

describe('interpretSaveReply', () => {
  it('saved, needs the card, or failed', () => {
    expect(interpretSaveReply({ ok: true, data: { wordKey: 'k' } })).toEqual({
      kind: 'saved',
      wordKey: 'k',
    });
    for (const code of ['SETUP_REQUIRED', 'INVALID_API_KEY', 'MODEL_UNAVAILABLE']) {
      expect(interpretSaveReply({ ok: false, error: { code } })).toEqual({ kind: 'needs-card' });
    }
    for (const reply of [
      { ok: false, error: { code: 'RATE_LIMITED' } },
      { ok: false, error: { code: 'NETWORK_ERROR' } },
      { ok: false, error: { code: 'PERMISSION_DENIED' } },
      { ok: true, data: {} },
      undefined,
      'x',
    ]) {
      expect(interpretSaveReply(reply)).toEqual({ kind: 'failed' });
    }
  });
});

describe('createWordSaver', () => {
  it('sends the selection and nothing about where it was read, and cancels on abort', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const saver = createWordSaver({
      send: (message) => {
        sent.push(message as Record<string, unknown>);
        return Promise.resolve({ ok: true, data: { wordKey: 'k' } });
      },
      newId: () => 'req-1',
    });
    const control = new AbortController();
    expect(await saver.saveWord({ snapshot, signal: control.signal })).toEqual({
      kind: 'saved',
      wordKey: 'k',
    });
    expect(sent[0]).toEqual({ v: 1, type: 'SAVE_WORD_LOOKUP', requestId: 'req-1', snapshot });
    control.abort();
    await Promise.resolve();
    expect(sent[1]).toEqual({ v: 1, type: 'AI_CANCEL', requestId: 'req-1' });
  });

  it('asks and removes through the existing word routes; a missing answer is not saved', async () => {
    const send = vi.fn((message: unknown) => {
      const type = (message as { type: string }).type;
      return Promise.resolve(
        type === 'GET_WORD_SAVED'
          ? { ok: true, data: { saved: true, wordKey: 'k' } }
          : { ok: true, data: { removed: true } },
      );
    });
    const saver = createWordSaver({ send, newId: () => 'r' });
    expect(await saver.isWordSaved('bank')).toEqual({ saved: true, wordKey: 'k' });
    // The question carries the key of the normalized text, never the text.
    expect(send).toHaveBeenLastCalledWith({
      v: 1,
      type: 'GET_WORD_SAVED',
      wordKey: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(JSON.stringify(send.mock.calls.at(-1))).not.toContain('bank');
    expect(await saver.unsaveWord('k')).toBe(true);
    const silent = createWordSaver({
      send: () => Promise.reject(new Error('gone')),
      newId: () => 'r',
    });
    expect(await silent.isWordSaved('bank')).toBeNull();
    expect(await silent.unsaveWord('k')).toBe(false);
    expect(await silent.saveWord({ snapshot, signal: new AbortController().signal })).toEqual({
      kind: 'failed',
    });
  });
});
