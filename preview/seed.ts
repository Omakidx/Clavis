import { wordKey } from '../shared/api-contract/words';
import type { WordData } from '../shared/api-contract/records';
import { appendChatPair } from '../lib/data/chat';
import { createIdbHighlightStore } from '../lib/data/highlights';
import { deleteDatabase } from '../lib/data/db';
import { putCover } from '../lib/data/covers';
import { saveProgress } from '../lib/data/documents';
import { renderCover } from '../lib/pdf/cover';
import { loadPdfJs } from '../lib/pdf/pdfjs';
import { putWord } from '../lib/data/words';
import { sha256Hex, samplePdfs } from './sample-pdf';

const DAY = 24 * 60 * 60 * 1000;
const MODEL = 'openai/gpt-oss-20b';
const WEB = (title: string, url: string) => ({ kind: 'webpage' as const, title, url });
const PDF = (title: string, fingerprint: string | null, page: number) => ({
  kind: 'pdf' as const,
  title,
  fingerprint,
  page,
});

export interface SeededDocs {
  attention: string;
  maps: string;
}

/** Wipe the local database and fill it with a realistic library (15 words, 4 documents). */
export async function seedLibrary(opts: { empty: boolean }): Promise<SeededDocs> {
  await deleteDatabase().catch(() => undefined);
  const pdfs = await samplePdfs();
  const signedInNow = async () => false;
  if (opts.empty) return { attention: pdfs.attention.fingerprint, maps: pdfs.maps.fingerprint };
  const fpReport = await sha256Hex('preview/quarterly-report');
  const fpNotes = await sha256Hex('preview/field-notes');
  const now = Date.now();

  type W = [
    text: string,
    summary: string,
    source: WordData['source'],
    ago: number,
    extra?: Partial<WordData['meaning']> | null,
    ctx?: [string, string],
  ];
  const words: W[] = [
    [
      'ephemeral',
      'Lasting a very short time; fleeting.',
      PDF(pdfs.attention.title, pdfs.attention.fingerprint, 1),
      0.2,
      {
        contextualMeaning:
          'Attention is described as a spotlight that moves on quickly: it never stays on one thing for long.',
        definition: 'adjective: lasting for only a short time.',
        examples: [
          { sentence: 'The ephemeral beauty of cherry blossoms draws crowds every spring.' },
          { sentence: 'Fame can be ephemeral.' },
        ],
      },
      ['Attention is the ', ' spotlight of the mind.'],
    ],
    [
      'serendipity',
      'A fortunate discovery made by chance.',
      PDF(pdfs.attention.title, pdfs.attention.fingerprint, 1),
      0.5,
      {
        contextualMeaning:
          'Useful ideas that arrive when you leave room for the unexpected, not a plan.',
        definition: 'noun: the occurrence of happy events by accident.',
      },
    ],
    [
      'ubiquitous',
      'Found everywhere at the same time.',
      WEB('Why notifications win', 'https://example.com/blog/notifications'),
      1,
      null,
      ['', ' notifications compete for that bench all day.'],
    ],
    [
      'meticulous',
      'Showing great attention to detail; very careful and precise, sometimes to an excessive degree.',
      WEB('How to read slowly', 'https://example.com/blog/slow-reading'),
      2,
      {
        contextualMeaning:
          'A meticulous reader slows down and lets each sentence finish before deciding what it means. The word praises care, and in some contexts hints at fussiness.',
        definition: 'adjective: showing great attention to detail; very careful and precise.',
        examples: [
          { sentence: 'She kept meticulous records of every experiment.', note: 'Positive sense.' },
          {
            sentence: 'His meticulous planning left no room for surprise.',
            note: 'Mild criticism.',
          },
        ],
        caveat:
          'The sense shifts slightly by region; in British English it can sound more critical.',
      },
    ],
    [
      'forgetting curve',
      'The steep early drop in memory after learning something, which then levels off.',
      PDF(pdfs.attention.title, pdfs.attention.fingerprint, 2),
      3,
    ],
    [
      'paraphrase',
      'To restate something in different words while keeping its meaning.',
      PDF(pdfs.attention.title, pdfs.attention.fingerprint, 2),
      3.5,
    ],
    [
      'surveyor',
      'A person who measures land and records the positions of its features.',
      PDF(pdfs.maps.title, pdfs.maps.fingerprint, 1),
      5,
    ],
    [
      'latitude',
      'Distance north or south of the equator, measured in degrees.',
      PDF(pdfs.maps.title, pdfs.maps.fingerprint, 1),
      5.2,
    ],
    [
      'bargain',
      'An agreement between two sides about what each will give or do; here, an unspoken one.',
      PDF(pdfs.maps.title, pdfs.maps.fingerprint, 2),
      5.4,
    ],
    [
      'juxtaposition',
      'Placing two things side by side so that their differences stand out.',
      WEB('Notes on essay structure', 'https://example.org/essays/structure'),
      8,
    ],
    [
      'equivocate',
      'To use vague or double-meaning language to avoid committing to a position.',
      WEB('The politics of language', 'https://example.org/essays/language'),
      9,
    ],
    ['laconic', 'Using very few words.', WEB('Style guide', 'https://example.org/style'), 12],
    [
      'hitherto',
      'Until now or until the point in time under discussion.',
      PDF('Quarterly Report 2026', fpReport, 3),
      14,
    ],
    [
      'amortization',
      'Spreading the cost of an asset or loan over its useful life, in regular amounts.',
      PDF('Quarterly Report 2026', fpReport, 7),
      15,
      {
        contextualMeaning:
          'In the report, amortization lowers reported profit each quarter even though no cash leaves the company at that moment.',
        definition:
          'noun: the gradual write-off of the initial cost of an asset, or the gradual repayment of a debt.',
        examples: [
          { sentence: 'The amortization schedule runs for ten years.' },
          { sentence: 'Software licences are amortized over three years.' },
        ],
      },
    ],
    [
      'taciturn',
      'Reserved and saying little.',
      WEB('Character sketches', 'https://example.net/fiction/sketches'),
      20,
    ],
  ];

  const keys = new Map<string, string>();
  for (const [text, summary, source, ago, extra, ctx] of words) {
    const key = await wordKey(text);
    keys.set(text, key);
    const data: WordData = {
      text,
      language: 'en',
      meaning: { title: text, summary, model: MODEL, ...(extra ?? {}) },
      ...(ctx === undefined ? {} : { contextBefore: ctx[0], contextAfter: ctx[1] }),
      source,
      createdAt: now - Math.round(ago * DAY),
    };
    await putWord(key, data, { signedIn: signedInNow, now: () => data.createdAt });
  }

  // Chats on three words.
  const chat = async (text: string, turns: [string, string][]) => {
    const key = keys.get(text)!;
    let at = now - DAY / 3;
    for (const [q, a] of turns) {
      await appendChatPair(
        key,
        [
          { id: crypto.randomUUID(), role: 'user', content: q, createdAt: (at += 60_000) },
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: a,
            createdAt: (at += 5_000),
            model: MODEL,
          },
        ],
        { signedIn: signedInNow, now: () => at },
      );
    }
  };
  await chat('ephemeral', [
    [
      'Where does the word come from?',
      'It comes from Greek ephemeros, "lasting only a day": epi- (on) plus hemera (day). It first described fevers that lasted a day.',
    ],
    [
      'Give me an example about the weather.',
      'Here is one: "The morning mist was ephemeral; by nine o’clock the sun had burned it away."',
    ],
  ]);
  await chat('meticulous', [
    [
      'Is this a compliment?',
      'Usually yes, it praises careful work. It can turn critical when the care becomes excessive, so tone and context matter.',
    ],
  ]);
  await chat('amortization', [
    [
      'What is the difference from depreciation?',
      'Both spread a cost over time. Depreciation is used for physical assets such as machines; amortization for intangible ones such as patents, or for repaying a loan.',
    ],
    [
      'Can you give a tiny numeric example?',
      'A 3,000 licence amortized over 3 years is written off at 1,000 per year.',
    ],
    ['Thanks, that helps.', 'Glad it does. Ask if you want the loan version too.'],
  ]);

  // Documents (progress at different times) and highlights.
  const doc = (
    fp: string,
    title: string,
    pages: number,
    bytes: number,
    page: number,
    offset: number,
    ago: number,
  ) =>
    saveProgress(
      fp,
      { title, pageCount: pages, fileBytes: bytes, lastPage: page, pageOffset: offset },
      { signedIn: signedInNow, now: () => now - Math.round(ago * DAY) },
    );
  await doc(
    pdfs.attention.fingerprint,
    pdfs.attention.title,
    pdfs.attention.pageCount,
    pdfs.attention.bytes.length,
    2,
    0.35,
    0.1,
  );
  await doc(
    pdfs.maps.fingerprint,
    pdfs.maps.title,
    pdfs.maps.pageCount,
    pdfs.maps.bytes.length,
    1,
    0.6,
    1.5,
  );
  await doc(fpReport, 'Quarterly Report 2026', 12, 2_100_000, 5, 0.4, 6);
  await doc(fpNotes, 'Field Notes, Northern Survey', 34, 8_400_000, 22, 0.8, 18);

  const marks = createIdbHighlightStore({ signedIn: signedInNow });
  const mark = (
    page: number,
    start: number,
    end: number,
    color: 'yellow' | 'green' | 'blue' | 'pink',
    ago: number,
  ) => ({
    id: crypto.randomUUID(),
    page,
    start,
    end,
    color,
    createdAt: now - Math.round(ago * DAY),
  });
  await marks.add(pdfs.attention.fingerprint, [
    mark(1, 36, 120, 'yellow', 0.2),
    mark(1, 300, 380, 'green', 0.2),
    mark(2, 40, 140, 'pink', 0.1),
    mark(3, 20, 90, 'blue', 0.1),
  ]);
  await marks.add(pdfs.maps.fingerprint, [
    mark(1, 30, 100, 'yellow', 1.5),
    mark(2, 50, 130, 'green', 1.4),
  ]);
  await marks.add(fpReport, [
    mark(3, 10, 70, 'yellow', 6),
    mark(5, 5, 60, 'blue', 6),
    mark(7, 20, 90, 'pink', 6),
  ]);

  // Real covers (page 1, drawn by PDF.js exactly as the reader does) for the two PDFs that have
  // bytes; the other two documents show the icon fallback.
  try {
    const { lib } = await loadPdfJs();
    for (const sample of [pdfs.attention, pdfs.maps]) {
      const task = lib.getDocument({ data: sample.bytes.slice() });
      const loaded = await task.promise;
      const cover = await renderCover(loaded);
      if (cover !== null) await putCover(sample.fingerprint, cover);
      await task.destroy();
    }
  } catch (error) {
    console.warn('[preview] cover seeding failed', error);
  }

  return { attention: pdfs.attention.fingerprint, maps: pdfs.maps.fingerprint };
}
