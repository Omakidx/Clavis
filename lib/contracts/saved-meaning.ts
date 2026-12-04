import type { ExplainResult } from './explain';

/** The meaning a saved word keeps: the core result's fields, never anything else the model sent. */
export interface SavedMeaningInput {
  title: string;
  summary: string;
  contextualMeaning?: string;
  definition?: string;
  examples?: { sentence: string; note?: string }[];
  caveat?: string;
  model: string;
}

/**
 * The fields of a core result that a saved word keeps (docs/clavis-sync-design.md 7.5). Shared by
 * the card's Save button and the background's "look up and save" so both save exactly the same
 * thing. Type-only imports: it adds nothing to a content script bundle.
 */
export function savedMeaningOf(result: ExplainResult): SavedMeaningInput {
  const meaning: Record<string, unknown> = {};
  for (const key of [
    'title',
    'summary',
    'contextualMeaning',
    'definition',
    'caveat',
    'model',
  ] as const) {
    if (result[key] !== undefined) meaning[key] = result[key];
  }
  if (result.examples !== undefined) {
    meaning['examples'] = result.examples.map(({ sentence, note }) =>
      note === undefined ? { sentence } : { sentence, note },
    );
  }
  return meaning as unknown as SavedMeaningInput;
}
