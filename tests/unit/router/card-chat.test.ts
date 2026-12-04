import { beforeEach, describe, expect, it } from 'vitest';
import { appendChatPair, listChat } from '../../../lib/data/chat';
import { getWord, putWord } from '../../../lib/data/words';
import { wordKey } from '../../../shared/api-contract/words';
import { sampleWord } from '../data/fixtures';
import {
  KEY_MESSAGES,
  RUNTIME_ID,
  REQ_A,
  REQ_B,
  contentSender,
  createHarness,
  makeReady,
  pageSender,
  panelSender,
  popupSender,
  type Harness,
} from './harness';

const INVALID = { ok: false, error: { code: 'INVALID_REQUEST' } };
const out = { signedIn: () => Promise.resolve(false) };
const snapshot = { selectionId: REQ_B, source: 'webpage', kind: 'word', text: 'bank' };
const lookup = (over: object = {}) => ({
  v: 1,
  type: 'SAVE_WORD_LOOKUP',
  requestId: REQ_A,
  snapshot,
  ...over,
});
const ask = (over: object = {}) => ({
  v: 1,
  type: 'CARD_CHAT_SEND',
  requestId: REQ_A,
  text: 'bank',
  message: 'Is it related to banco?',
  ...over,
});

let h: Harness;
beforeEach(() => {
  h = createHarness();
});

describe('SAVE_WORD_LOOKUP (the toolbar Save: look up and save, no card)', () => {
  it('runs the same core request as Lookup and saves the answer from the sender`s own page', async () => {
    await makeReady(h);
    const reply = await h.call(lookup(), contentSender());
    expect(reply).toMatchObject({ ok: true, data: { wordKey: await wordKey('bank') } });
    expect(h.provider.explain).toHaveBeenCalledTimes(1);
    expect(h.provider.explain.mock.calls[0]?.[0]).toMatchObject({
      mode: 'core',
      detailLevel: 'standard',
      snapshot: { text: 'bank' },
    });
    const saved = await getWord(await wordKey('bank'));
    expect(saved?.meaning.summary).toBe('A financial institution.');
    // The source comes from the browser's sender, not from the message.
    expect(saved?.source).toMatchObject({ kind: 'webpage', url: 'https://example.com/article' });
  });

  it('never sends the disclosure acknowledgement itself: the reply says it is owed and nothing is saved', async () => {
    await h.call(KEY_MESSAGES['SET_API_KEY'], pageSender('/options.html'));
    const reply = (await h.call(lookup(), contentSender())) as {
      ok: boolean;
      error: { code: string; reason?: string };
    };
    expect(reply.ok).toBe(false);
    expect(reply.error).toMatchObject({ code: 'SETUP_REQUIRED', reason: 'disclosure' });
    expect(h.provider.explain).not.toHaveBeenCalled();
    expect(await getWord(await wordKey('bank'))).toBeUndefined();
  });

  it('sends nothing and saves nothing without a key', async () => {
    expect(await h.call(lookup(), contentSender())).toMatchObject({
      ok: false,
      error: { code: 'SETUP_REQUIRED' },
    });
    expect(h.provider.explain).not.toHaveBeenCalled();
  });

  it('refuses a sentence, an over-long phrase and a bad shape', async () => {
    await makeReady(h);
    for (const bad of [
      lookup({ snapshot: { ...snapshot, kind: 'sentence', text: 'A whole sentence here.' } }),
      lookup({ snapshot: { ...snapshot, kind: 'phrase', text: 'x'.repeat(201) } }),
      lookup({ extra: 1 }),
      lookup({ requestId: 'nope' }),
    ]) {
      expect(await h.call(bad, contentSender())).toMatchObject(INVALID);
    }
    expect(h.provider.explain).not.toHaveBeenCalled();
  });

  it.each([
    ['the reader', pageSender('/reader.html', 3)],
    ['the side panel', panelSender(5)],
    ['the library', pageSender('/library.html', 8)],
    ['the popup', popupSender()],
    ['the options page', pageSender('/options.html')],
  ])('is refused from %s', async (_name, sender) => {
    await makeReady(h);
    expect(await h.call(lookup(), sender)).toMatchObject(INVALID);
    expect(h.provider.explain).not.toHaveBeenCalled();
  });

  it('shares the sender`s AI rate limit with Lookup', async () => {
    await makeReady(h);
    let limited = false;
    for (let i = 0; i < 40 && !limited; i += 1) {
      const reply = (await h.call(lookup(), contentSender())) as {
        ok: boolean;
        error?: { code: string };
      };
      limited = !reply.ok && reply.error?.code === 'RATE_LIMITED';
    }
    expect(limited).toBe(true);
  });
});

describe('CARD_CHAT_SEND (a question from the card about the word it saved)', () => {
  beforeEach(async () => {
    await putWord(await wordKey('bank'), sampleWord(), out);
  });

  it('answers a word saved from the sender`s own origin, stores both messages and returns only the new answer', async () => {
    await makeReady(h);
    h.chatProvider.chat.mockResolvedValueOnce({ text: 'Yes: banco.', model: 'm' });
    const reply = (await h.call(ask(), contentSender())) as {
      ok: boolean;
      data: { assistant: { content: string }; history?: unknown };
    };
    expect(reply).toMatchObject({ ok: true, data: { assistant: { content: 'Yes: banco.' } } });
    expect(Object.keys(reply.data).sort()).toEqual(['assistant', 'userMessageId']);
    const stored = await listChat(await wordKey('bank'));
    expect(stored.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('puts the saved word, its meaning, context and the stored chat in the Groq request, never from the message', async () => {
    await makeReady(h);
    await h.call(ask({ message: 'First?' }), contentSender());
    await h.call(ask({ message: 'Second?', requestId: REQ_B }), contentSender());
    const second = JSON.stringify(h.chatProvider.chat.mock.calls[1]?.[0]);
    expect(second).toContain('bank');
    expect(second).toContain('A financial institution.');
    expect(second).toContain('First?');
    expect(second).toContain('Second?');
  });

  it('does not chat about a word saved from another origin, or one that is not saved (they look the same)', async () => {
    await makeReady(h);
    await putWord(
      await wordKey('river'),
      sampleWord({
        text: 'river',
        source: { kind: 'webpage', url: 'https://other.example/page', title: null },
      }),
      out,
    );
    for (const text of ['river', 'never saved']) {
      expect(await h.call(ask({ text }), contentSender())).toMatchObject({
        ok: false,
        error: { code: 'NOT_FOUND' },
      });
    }
    expect(h.chatProvider.chat).not.toHaveBeenCalled();
    expect(await listChat(await wordKey('river'))).toEqual([]);
  });

  it('accepts no word key from a card host (a key field is a bad shape)', async () => {
    await makeReady(h);
    expect(await h.call(ask({ wordKey: await wordKey('bank') }), contentSender())).toMatchObject(
      INVALID,
    );
    expect(h.chatProvider.chat).not.toHaveBeenCalled();
  });

  it('needs the key and the acknowledged disclosure, like every question', async () => {
    expect(await h.call(ask(), contentSender())).toMatchObject({
      ok: false,
      error: { code: 'SETUP_REQUIRED' },
    });
    await h.call(KEY_MESSAGES['SET_API_KEY'], pageSender('/options.html'));
    expect(await h.call(ask(), contentSender())).toMatchObject({
      ok: false,
      error: { code: 'SETUP_REQUIRED', reason: 'disclosure' },
    });
    expect(h.chatProvider.chat).not.toHaveBeenCalled();
  });

  it('keeps the question length limit', async () => {
    await makeReady(h);
    expect(await h.call(ask({ message: 'x'.repeat(2001) }), contentSender())).toMatchObject(
      INVALID,
    );
    expect(await h.call(ask({ message: '  ' }), contentSender())).toMatchObject(INVALID);
  });

  it('is open to the reader and the practice page, and to nobody else', async () => {
    await makeReady(h);
    expect(await h.call(ask(), pageSender('/practice.html', 4))).toMatchObject({ ok: true });
    for (const sender of [
      panelSender(5),
      pageSender('/library.html', 8),
      popupSender(),
      pageSender('/options.html'),
    ]) {
      expect(await h.call(ask(), sender)).toMatchObject(INVALID);
    }
  });

  it('cancels only the sender`s own request', async () => {
    await makeReady(h);
    expect(
      await h.call({ v: 1, type: 'CARD_CHAT_CANCEL', requestId: REQ_A }, contentSender()),
    ).toMatchObject({ ok: true, data: { cancelled: false } });
    expect(
      await h.call({ v: 1, type: 'CARD_CHAT_CANCEL', requestId: REQ_A }, panelSender(5)),
    ).toMatchObject(INVALID);
  });
});

// ---- security review follow-ups (L-1, L-2, L-3, I-1) ---------------------------------------

const SITE = 'https://site.com/page';
const frameSender = (frameUrl: string, frameOrigin: string, tabUrl = SITE) => ({
  id: RUNTIME_ID,
  url: frameUrl,
  origin: frameOrigin,
  frameId: 3,
  tab: { id: 5, url: tabUrl },
});
const top = () => contentSender(5, SITE);
const evilFrame = () => frameSender('https://evil.example/ad', 'https://evil.example');
const sameOriginFrame = () => frameSender('https://site.com/embed', 'https://site.com');
const siteWord = (over: object = {}) =>
  sampleWord({
    source: { kind: 'webpage', url: 'https://site.com/story', title: null },
    ...over,
  });

describe('a frame of another origin inside the page (L-1)', () => {
  beforeEach(async () => {
    await putWord(await wordKey('bank'), siteWord(), out);
  });

  it('cannot chat about, read, save, unsave or look-up-and-save a word of the page`s origin', async () => {
    await makeReady(h);
    expect(await h.call(ask(), evilFrame())).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(h.chatProvider.chat).not.toHaveBeenCalled();
    expect(
      await h.call({ v: 1, type: 'GET_WORD_SAVED', wordKey: await wordKey('bank') }, evilFrame()),
    ).toMatchObject({ ok: true, data: { saved: false } });
    expect(
      await h.call(
        {
          v: 1,
          type: 'SAVE_WORD',
          snapshot,
          meaning: { title: 't', summary: 's', model: 'm' },
        },
        evilFrame(),
      ),
    ).toMatchObject({ ok: false, error: { code: 'PERMISSION_DENIED' } });
    expect(await h.call(lookup(), evilFrame())).toMatchObject({
      ok: false,
      error: { code: 'PERMISSION_DENIED' },
    });
    expect(h.provider.explain).not.toHaveBeenCalled();
    expect(
      await h.call({ v: 1, type: 'UNSAVE_WORD', wordKey: await wordKey('bank') }, evilFrame()),
    ).toMatchObject(INVALID);
    expect(await getWord(await wordKey('bank'))).toBeDefined();
  });

  it('cannot save a new word either: a save is never credited to the host page', async () => {
    await makeReady(h);
    const reply = await h.call(
      {
        v: 1,
        type: 'SAVE_WORD',
        snapshot: { ...snapshot, text: 'river' },
        meaning: { title: 't', summary: 's', model: 'm' },
      },
      evilFrame(),
    );
    expect(reply).toMatchObject({ ok: false, error: { code: 'PERMISSION_DENIED' } });
    expect(await getWord(await wordKey('river'))).toBeUndefined();
  });

  it('a same-origin iframe (and an inherited-origin about:blank frame) still works like the top page', async () => {
    await makeReady(h);
    h.chatProvider.chat.mockResolvedValue({ text: 'ok', model: 'm' });
    expect(await h.call(ask(), sameOriginFrame())).toMatchObject({ ok: true });
    expect(
      await h.call(
        { v: 1, type: 'GET_WORD_SAVED', wordKey: await wordKey('bank') },
        frameSender('about:blank', 'https://site.com'),
      ),
    ).toMatchObject({ ok: true, data: { saved: true } });
    expect(await h.call(lookup({ snapshot: { ...snapshot, text: 'river' } }), top())).toMatchObject(
      {
        ok: true,
      },
    );
  });

  it('a frame with no usable origin of its own gets nothing', async () => {
    await makeReady(h);
    const blank = { ...frameSender('about:blank', 'null'), origin: undefined };
    expect(await h.call(ask(), blank)).toMatchObject({ ok: false });
    expect(await h.call(lookup(), blank)).toMatchObject({ ok: false });
  });
});

describe('SAVE_WORD_LOOKUP spends nothing on a save that cannot happen (L-3)', () => {
  it('a word saved from another origin is refused before the provider is called', async () => {
    await makeReady(h);
    await putWord(
      await wordKey('bank'),
      sampleWord({ source: { kind: 'webpage', url: 'https://other.example/p', title: null } }),
      out,
    );
    expect(await h.call(lookup(), top())).toMatchObject({
      ok: false,
      error: { code: 'PERMISSION_DENIED' },
    });
    expect(h.provider.explain).not.toHaveBeenCalled();
  });

  it('a word saved from a PDF is refused the same way', async () => {
    await makeReady(h);
    await putWord(
      await wordKey('bank'),
      sampleWord({ source: { kind: 'pdf', fingerprint: null, title: null, page: 1 } }),
      out,
    );
    expect(await h.call(lookup(), top())).toMatchObject({
      ok: false,
      error: { code: 'PERMISSION_DENIED' },
    });
    expect(h.provider.explain).not.toHaveBeenCalled();
  });

  it('uses one save token (not two) for a successful look-up and save', async () => {
    await makeReady(h);
    expect(await h.call(lookup(), top())).toMatchObject({ ok: true });
    expect(h.provider.explain).toHaveBeenCalledTimes(1);
  });
});

describe('the history a card sends to Groq (L-2)', () => {
  const sent = (call: number) => JSON.stringify(h.chatProvider.chat.mock.calls[call]?.[0]);

  beforeEach(async () => {
    await putWord(await wordKey('bank'), siteWord(), out);
    await appendChatPair(
      await wordKey('bank'),
      [
        {
          id: 'a0000000-0000-4000-8000-000000000001',
          role: 'user',
          content: 'OLDQUESTION',
          createdAt: 1,
        },
        {
          id: 'a0000000-0000-4000-8000-000000000002',
          role: 'assistant',
          content: 'OLDANSWER',
          model: 'm',
          createdAt: 2,
        },
      ],
      out,
    );
  });

  it('is only this card session`s own messages, never the stored library chat', async () => {
    await makeReady(h);
    h.chatProvider.chat.mockResolvedValueOnce({ text: 'ANSWER-ONE', model: 'm' });
    await h.call(ask({ message: 'QUESTION-ONE' }), top());
    expect(sent(0)).not.toContain('OLDQUESTION');
    expect(sent(0)).not.toContain('OLDANSWER');
    await h.call(ask({ message: 'QUESTION-TWO', requestId: REQ_B }), top());
    expect(sent(1)).toContain('QUESTION-ONE');
    expect(sent(1)).toContain('ANSWER-ONE');
    expect(sent(1)).not.toContain('OLDQUESTION');
    // Everything is still kept with the word.
    expect((await listChat(await wordKey('bank'))).map((m) => m.content)).toEqual(
      expect.arrayContaining(['OLDQUESTION', 'QUESTION-ONE', 'QUESTION-TWO']),
    );
  });

  it('a new card (another tab, frame or document) starts empty; the library still sends the whole chat', async () => {
    await makeReady(h);
    await h.call(ask({ message: 'QUESTION-ONE' }), top());
    await h.call(ask({ message: 'QUESTION-TWO', requestId: REQ_B }), contentSender(9, SITE));
    expect(sent(1)).not.toContain('QUESTION-ONE');
    await h.call(
      {
        v: 1,
        type: 'WORD_CHAT_SEND',
        requestId: REQ_A,
        wordKey: await wordKey('bank'),
        message: 'Q3',
      },
      pageSender('/library.html', 8),
    );
    expect(sent(2)).toContain('OLDQUESTION');
    expect(sent(2)).toContain('QUESTION-ONE');
  });
});

describe('private windows (I-1)', () => {
  const incognito = () => ({ ...top(), tab: { id: 5, url: SITE, incognito: true } });

  it('refuse the card chat outright, whatever the word', async () => {
    await makeReady(h);
    await putWord(await wordKey('bank'), siteWord(), out);
    expect(await h.call(ask(), incognito())).toMatchObject({
      ok: false,
      error: { code: 'PERMISSION_DENIED' },
    });
    expect(h.chatProvider.chat).not.toHaveBeenCalled();
  });

  it('keep today`s save semantics: the toolbar Save saves the word without an address', async () => {
    await makeReady(h);
    expect(await h.call(lookup(), incognito())).toMatchObject({ ok: true });
    expect((await getWord(await wordKey('bank')))?.source).toMatchObject({
      kind: 'webpage',
      url: null,
    });
  });
});
