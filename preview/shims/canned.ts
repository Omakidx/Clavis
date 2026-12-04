/** PREVIEW-ONLY canned model answers. Plain, believable text so cards and panels look populated. */

interface Entry {
  title: string;
  summary: string;
  contextual: string;
  definition: string;
  examples: [string, string];
  origin: string;
  synonyms: string[];
  antonyms: string[];
}

const WORDS: Record<string, Entry> = {
  ephemeral: {
    title: 'ephemeral',
    summary: 'Lasting a very short time; fleeting.',
    contextual:
      'Here the writer says attention is like a spotlight that moves on quickly: it never stays on one thing for long.',
    definition: 'adjective: lasting for only a short time.',
    examples: [
      'The ephemeral beauty of cherry blossoms draws crowds every spring.',
      'Fame can be ephemeral; yesterday’s headline is today’s footnote.',
    ],
    origin: 'From Greek ephemeros, "lasting only a day", from epi- "on" + hemera "day".',
    synonyms: ['fleeting', 'transient', 'short-lived', 'momentary'],
    antonyms: ['lasting', 'permanent', 'enduring'],
  },
  serendipity: {
    title: 'serendipity',
    summary: 'A fortunate discovery made by chance.',
    contextual:
      'The author means useful ideas that arrive when you leave room for the unexpected, not a plan.',
    definition: 'noun: the occurrence of happy or beneficial events by accident.',
    examples: [
      'It was pure serendipity that we met on the same train.',
      'Many discoveries in science began as serendipity.',
    ],
    origin:
      'Coined by Horace Walpole in 1754 after the Persian fairy tale "The Three Princes of Serendip".',
    synonyms: ['luck', 'chance', 'fortune'],
    antonyms: ['misfortune', 'design'],
  },
  ubiquitous: {
    title: 'ubiquitous',
    summary: 'Found everywhere at the same time.',
    contextual:
      'Notifications are described as being in every place you look, which is why they compete for your focus.',
    definition: 'adjective: present, appearing or found everywhere.',
    examples: [
      'Smartphones are now ubiquitous.',
      'The ubiquitous hum of traffic faded into the background.',
    ],
    origin: 'From Latin ubique, "everywhere".',
    synonyms: ['omnipresent', 'widespread', 'pervasive'],
    antonyms: ['rare', 'scarce'],
  },
  meticulous: {
    title: 'meticulous',
    summary: 'Showing great attention to detail; very careful.',
    contextual: 'A meticulous reader is one who reads slowly and checks each sentence.',
    definition: 'adjective: showing great attention to detail; very careful and precise.',
    examples: [
      'She kept meticulous records of every experiment.',
      'A meticulous editor catches what others skim past.',
    ],
    origin:
      'From Latin meticulosus, "fearful", from metus "fear"; the sense shifted to "overly careful".',
    synonyms: ['careful', 'thorough', 'painstaking'],
    antonyms: ['careless', 'sloppy'],
  },
};

const SEL = /<selected_text_[a-z0-9]+>([\s\S]*?)<\/selected_text_[a-z0-9]+>/i;
const WORD = /<word_[a-z0-9]+>([\s\S]*?)<\/word_[a-z0-9]+>/i;
const QUESTION = /<question_[a-z0-9]+>([\s\S]*?)<\/question_[a-z0-9]+>/i;
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Only the user message holds the quoted data; the system prompt merely names the tags. */
const userText = (messages: { role?: string; content: string }[]): string =>
  messages
    .filter((m) => m.role === 'user' || m.role === undefined)
    .map((m) => m.content)
    .join('\n');

function selectionOf(messages: { role?: string; content: string }[]): string {
  const text = userText(messages);
  const found = SEL.exec(text)?.[1] ?? WORD.exec(text)?.[1] ?? 'this passage';
  return unescape(found).replace(/\s+/g, ' ').trim();
}

function entryFor(selection: string): Entry {
  const known = WORDS[selection.toLowerCase().replace(/[^a-z]/g, '')];
  if (known) return known;
  const short = selection.length > 48 ? `${selection.slice(0, 45)}…` : selection;
  const phrase = selection.split(' ').length > 1;
  return {
    title: short,
    summary: phrase
      ? 'A passage that makes one clear point and supports it with a short, concrete example.'
      : `A term whose meaning depends on how it is used in the surrounding text.`,
    contextual: phrase
      ? `In this passage the writer is explaining an idea in plain terms: "${short}" is the sentence that states it.`
      : `Here "${short}" is used in its ordinary sense; the nearby words make the intended meaning clear.`,
    definition: phrase ? 'A sentence or phrase taken from the text.' : 'A word used in the text.',
    examples: [
      `She read the sentence twice before deciding what "${short.slice(0, 24)}" meant.`,
      'Context usually settles which sense of a word the author intends.',
    ],
    origin: 'The origin of this expression could not be traced with confidence.',
    synonyms: ['related term', 'similar word'],
    antonyms: [],
  };
}

export function answerExplain(
  mode: string,
  messages: { role?: string; content: string }[],
): unknown {
  const selection = selectionOf(messages);
  const e = entryFor(selection);
  switch (mode) {
    case 'etymology':
      return {
        overview: e.origin,
        confidence: WORDS[selection.toLowerCase()] ? 'known' : 'uncertain',
      };
    case 'related_words':
      return { synonyms: e.synonyms, antonyms: e.antonyms };
    case 'simplify':
      return {
        simplifiedText: `In simple words: ${selection.length > 160 ? `${selection.slice(0, 157)}…` : selection} — the same idea, said with shorter sentences and everyday words.`,
      };
    case 'grammar':
      return {
        grammar: `"${e.title}" works here as a ${selection.includes(' ') ? 'phrase' : 'single word'}. It fits the sentence around it without changing the verb tense, and it agrees with the subject in number.`,
      };
    case 'translate': {
      const text = messages.map((m) => m.content).join('\n');
      const language = /translat\w*\s+(?:in)?to\s+([A-Z][a-z]+)/.exec(text)?.[1] ?? 'Spanish';
      return {
        language,
        text: `[${language}] ${selection}`,
        literal: `[${language}, word for word] ${selection}`,
      };
    }
    default:
      return {
        title: e.title,
        summary: e.summary,
        contextualMeaning: e.contextual,
        definition: e.definition,
        examples: e.examples.map((sentence) => ({ sentence })),
      };
  }
}

export function answerChat(messages: { role?: string; content: string }[]): string {
  const text = userText(messages);
  const question = unescape(QUESTION.exec(text)?.[1] ?? '').trim();
  const word = unescape(WORD.exec(text)?.[1] ?? 'this word').trim();
  if (/etymolog|origin|come from/i.test(question)) {
    return `"${word}" has an older form in its source language, and its meaning has narrowed over time. I cannot look sources up, so treat this as a general account rather than a citation.`;
  }
  if (/example|sentence/i.test(question)) {
    return `Here is one: "Her notes on ${word} were short, but they made the whole chapter easier to remember." Want one in a more formal tone?`;
  }
  return `Good question. In the context you saved, "${word}" is used in its ordinary sense. ${question === '' ? '' : `About "${question.slice(0, 60)}": `}the surrounding sentence is the best clue, and swapping in a simpler word usually shows whether you have the meaning right.`;
}
