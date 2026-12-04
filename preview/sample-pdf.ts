import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/** Two small, generated PDFs with real selectable text, used by the reader and the library. */
export interface SamplePdf {
  key: 'attention' | 'maps';
  title: string;
  fileName: string;
  bytes: Uint8Array;
  fingerprint: string;
  pageCount: number;
}

const ATTENTION: { heading: string; body: string }[] = [
  {
    heading: 'Attention and Memory: Reading Notes',
    body: 'Attention is the ephemeral spotlight of the mind. What we notice is rarely what is most important; it is what is most vivid, most recent, or most surprising. A meticulous reader learns to slow down and let the sentence finish speaking before deciding what it means. Serendipity, in this sense, is not luck alone but the habit of leaving the margins of a page open for ideas that were not invited.\n\nResearchers describe working memory as a small workbench rather than a warehouse. Only a handful of items fit on it at once, and every new item pushes an older one toward the edge. Ubiquitous notifications compete for that bench all day, which is why a quiet room and a single document can feel almost luxurious.',
  },
  {
    heading: 'Why we forget what we read',
    body: 'A paragraph that is read once and never revisited tends to dissolve within a day. The forgetting curve is steep at first and then flattens, which means a short review soon after reading buys more than a long review much later. Highlighting helps only when it is sparse: a page that is entirely yellow carries no more information than a page that is entirely white.\n\nThe most durable notes are written in the reader’s own words. Paraphrasing forces the brain to rebuild the idea, and a rebuilt idea is easier to find again than a copied one. Pairing a new term with a concrete example, such as a place, a person or a sentence you once overheard, gives memory a second handle to pull.',
  },
  {
    heading: 'A practical routine',
    body: 'Begin with a question you want answered, and read until you find it. Mark one sentence per page at most. At the end of each section, close the document and write two lines from memory; then open it again and correct them. Finally, save the words you could not define without looking them up, along with the sentence they appeared in, so the meaning stays tied to its context.\n\nThis routine is deliberately modest. It takes ten extra minutes per chapter, and in return the chapter stays with you for weeks rather than hours.',
  },
];

const MAPS: { heading: string; body: string }[] = [
  {
    heading: 'A Short History of Maps',
    body: 'The earliest maps were not drawn to scale. They recorded what a traveller needed to remember: where the water was, which ridge to follow, how many days to the next village. A map was a reminder first and a picture second. Over centuries, surveyors replaced memory with measurement, and the ubiquitous grid of latitude and longitude turned the surface of the world into something that could be calculated.',
  },
  {
    heading: 'From parchment to pixels',
    body: 'Printing made maps cheap, and cheap maps changed behaviour: merchants planned routes they had never walked, and governments drew borders they had never seen. Today a map is a query as much as a document. We ask it a question, such as the quickest way home, and it redraws itself to answer. What has not changed is the old bargain: every map leaves something out, and the skill of reading one is knowing what.',
  },
];

function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (paragraph === '') {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line === '' ? word : `${line} ${word}`;
      if (measure(next) > width && line !== '') {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

async function build(
  key: SamplePdf['key'],
  title: string,
  fileName: string,
  pages: { heading: string; body: string }[],
): Promise<SamplePdf> {
  // Fixed dates and producer: the same bytes (so the same fingerprint) on every page load.
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const when = new Date('2026-01-01T00:00:00Z');
  pdf.setTitle(title);
  pdf.setProducer('Clavis preview');
  pdf.setCreator('Clavis preview');
  pdf.setCreationDate(when);
  pdf.setModificationDate(when);
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  for (const content of pages) {
    const page = pdf.addPage([612, 792]);
    page.drawText(content.heading, {
      x: 72,
      y: 700,
      size: 22,
      font: bold,
      color: rgb(0.1, 0.1, 0.15),
    });
    let y = 660;
    const lines = wrap(content.body, 468, (s) => font.widthOfTextAtSize(s, 13));
    for (const line of lines) {
      if (line !== '')
        page.drawText(line, { x: 72, y, size: 13, font, color: rgb(0.12, 0.12, 0.12) });
      y -= 21;
    }
  }
  const bytes = await pdf.save({ useObjectStreams: false });
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  const fingerprint = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { key, title, fileName, bytes, fingerprint, pageCount: pages.length };
}

let cached: Promise<{ attention: SamplePdf; maps: SamplePdf }> | undefined;
export function samplePdfs(): Promise<{ attention: SamplePdf; maps: SamplePdf }> {
  cached ??= Promise.all([
    build('attention', 'Attention and Memory', 'attention-and-memory.pdf', ATTENTION),
    build('maps', 'A Short History of Maps', 'short-history-of-maps.pdf', MAPS),
  ]).then(([attention, maps]) => ({ attention, maps }));
  return cached;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
