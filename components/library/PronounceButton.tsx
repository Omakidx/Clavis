import type { LocalWord } from '../../lib/data/db';
import { t } from '../../lib/i18n';
import { VolumeIcon } from './LibraryIcons';

/** The speaker button of a card or of the word view: speaks the word, or stops it while it plays. */
export function PronounceButton({
  word,
  speaking,
  onToggle,
}: {
  word: LocalWord;
  speaking: boolean;
  onToggle(wordKey: string, text: string, language?: string): void;
}) {
  return (
    <button
      type="button"
      className="library-speak"
      aria-label={t('libraryPronounce', word.text)}
      aria-pressed={speaking}
      title={t('libraryPronounce', word.text)}
      data-testid="library-pronounce"
      onClick={() => onToggle(word.wordKey, word.text, word.language)}
    >
      <VolumeIcon />
    </button>
  );
}
