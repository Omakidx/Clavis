import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { listAllChat } from '../../lib/data/chat';
import type { LocalWord } from '../../lib/data/db';
import { kickSync } from '../../lib/data/kick';
import { deleteWord, listWords } from '../../lib/data/words';
import { t } from '../../lib/i18n';
import { BookmarkIcon, PdfIcon } from '../common/Icons';
import { Button, LiveStatus, Notice } from '../common/ui';
import { buildWordsExport, downloadJson } from './export';
import { useLocalData } from './data';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChatIcon,
  DownloadIcon,
  CalendarIcon,
  GlobeIcon,
  SearchIcon,
} from './LibraryIcons';
import { PronounceButton } from './PronounceButton';
import { usePronounce } from './usePronounce';
import { WordDetail } from './WordDetail';

/** Words whose text, title or summary contains the query (case-insensitive). */
export function filterWords(words: readonly LocalWord[], query: string): LocalWord[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === '') return [...words];
  return words.filter((word) =>
    [word.text, word.meaning.title, word.meaning.summary].some((field) =>
      field.toLocaleLowerCase().includes(needle),
    ),
  );
}

type SourceFilter = 'all' | 'webpage' | 'pdf';
const FILTERS: readonly SourceFilter[] = ['all', 'webpage', 'pdf'];
const FILTER_KEY = {
  all: 'libraryFilterAll',
  webpage: 'libraryFilterWeb',
  pdf: 'libraryFilterPdf',
} as const;

/** Words saved from the chosen kind of source. */
export function filterBySource(words: readonly LocalWord[], filter: SourceFilter): LocalWord[] {
  return filter === 'all' ? [...words] : words.filter((word) => word.source.kind === filter);
}

type DateRange = 'any' | 'today' | 'week' | 'month' | 'year';
const RANGES: readonly DateRange[] = ['any', 'today', 'week', 'month', 'year'];
const RANGE_KEY = {
  any: 'libraryDateAny',
  today: 'libraryDateToday',
  week: 'libraryDateWeek',
  month: 'libraryDateMonth',
  year: 'libraryDateYear',
} as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Words saved within the range, counted back from `now` (today and this year start at local midnight / 1 January). */
export function filterByDate(
  words: readonly LocalWord[],
  range: DateRange,
  now: number = Date.now(),
): LocalWord[] {
  if (range === 'any') return [...words];
  const date = new Date(now);
  const since =
    range === 'today'
      ? new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
      : range === 'year'
        ? new Date(date.getFullYear(), 0, 1).getTime()
        : now - (range === 'week' ? 7 : 30) * DAY_MS;
  return words.filter((word) => word.createdAt >= since);
}

const WATCH = ['words'] as const;
const WATCH_CHAT = ['chat'] as const;

/** The icon tile of a card: a globe for web pages, a PDF sheet for PDFs. */
function SourceTile({ word }: { word: LocalWord }) {
  return (
    <span className="library-tile" aria-hidden="true">
      {word.source.kind === 'pdf' ? <PdfIcon /> : <GlobeIcon />}
    </span>
  );
}

export function SavedWords() {
  const { state } = useLocalData(listWords, WATCH);
  const chats = useLocalData(listAllChat, WATCH_CHAT);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [range, setRange] = useState<DateRange>('any');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const searchId = useId();
  const dateId = useId();
  const search = useRef<HTMLInputElement>(null);

  const words = useMemo(() => (state.status === 'ready' ? state.data : []), [state]);
  const shown = useMemo(
    () => filterByDate(filterBySource(filterWords(words, query), filter), range),
    [words, query, filter, range],
  );
  const pronounce = usePronounce(setMessage);
  const selected = words.find((word) => word.wordKey === selectedKey) ?? null;
  // Messages per word, for the chat marker on a card.
  const chatCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (chats.state.status === 'ready') {
      for (const message of chats.state.data) {
        counts.set(message.wordKey, (counts.get(message.wordKey) ?? 0) + 1);
      }
    }
    return counts;
  }, [chats.state]);
  // Where focus goes once the open word closes: the search box after a delete, the card after Back.
  const afterClose = useRef<'search' | string | null>(null);
  useEffect(() => {
    if (selectedKey !== null || afterClose.current === null) return;
    const target = afterClose.current;
    afterClose.current = null;
    if (target === 'search') search.current?.focus();
    else {
      document
        .querySelector<HTMLElement>(`[data-word-key="${CSS.escape(target)}"]`)
        ?.focus({ preventScroll: false });
    }
  }, [selectedKey]);

  if (state.status === 'loading') {
    return (
      <p className="clavis-muted" data-testid="library-loading">
        {t('libraryLoading')}
      </p>
    );
  }
  if (state.status === 'error') {
    return (
      <div role="alert" className="clavis-notice clavis-notice--danger" data-testid="library-error">
        <p>{t('libraryLoadError')}</p>
      </div>
    );
  }
  if (words.length === 0) {
    return (
      <section className="library-empty" data-testid="library-words-empty">
        <span className="library-tile library-tile--lg" aria-hidden="true">
          <BookmarkIcon />
        </span>
        <h2>{t('libraryWordsEmptyTitle')}</h2>
        <p>{t('libraryWordsEmptyBody')}</p>
      </section>
    );
  }

  const exportJson = (): void => {
    void (async () => {
      try {
        const chat = await listAllChat();
        downloadJson(buildWordsExport(words, chat, Date.now()), 'clavis-saved-words.json');
        setMessage(t('libraryExportDone', [String(words.length), String(chat.length)]));
      } catch {
        setMessage(t('libraryExportFailed'));
      }
    })();
  };

  const remove = async (word: LocalWord): Promise<void> => {
    try {
      await deleteWord(word.wordKey);
      void kickSync();
      afterClose.current = 'search';
      setSelectedKey(null);
      setMessage(t('libraryWordDeleted', word.text));
      // The word the focus was on is gone: keep keyboard users in the page (focus moves on render).
      search.current?.focus();
    } catch {
      setMessage(t('libraryDeleteFailed'));
    }
  };

  const close = (): void => {
    afterClose.current = selectedKey;
    setSelectedKey(null);
  };

  return (
    <div className={`library-words${selected === null ? '' : ' library-words--open'}`}>
      <div className="library-toolbar">
        <div className="library-search">
          <label className="clavis-sr-only" htmlFor={searchId}>
            {t('libraryWordsSearchLabel')}
          </label>
          <span className="library-search__icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <input
            ref={search}
            id={searchId}
            type="search"
            className="clavis-input library-search__input"
            value={query}
            autoComplete="off"
            placeholder={t('libraryWordsSearchLabel')}
            data-testid="library-search"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="library-chips" role="group" aria-label={t('libraryFilterLabel')}>
          {FILTERS.map((id) => (
            <button
              key={id}
              type="button"
              className="library-chip-btn"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {t(FILTER_KEY[id])}
            </button>
          ))}
        </div>
        <div className="library-date">
          <label className="clavis-sr-only" htmlFor={dateId}>
            {t('libraryDateLabel')}
          </label>
          <span className="library-date__icon" aria-hidden="true">
            <CalendarIcon />
          </span>
          <select
            id={dateId}
            className="clavis-select library-date__select"
            value={range}
            data-testid="library-date"
            onChange={(event) => setRange(event.target.value as DateRange)}
          >
            {RANGES.map((id) => (
              <option key={id} value={id}>
                {t(RANGE_KEY[id])}
              </option>
            ))}
          </select>
        </div>
        <p className="clavis-muted library-count" data-testid="library-count">
          {t('libraryWordsCount', String(shown.length))}
        </p>
        <Button
          className="clavis-button--icon library-export"
          data-testid="library-export"
          onClick={exportJson}
        >
          <DownloadIcon />
          {t('libraryExport')}
        </Button>
      </div>

      {selected === null ? (
        <p className="clavis-muted library-hint" data-testid="library-select-hint">
          {t('libraryWordsSelect')}
        </p>
      ) : null}

      <div className="library-split">
        <nav aria-label={t('libraryWordsListLabel')} className="library-list-wrap">
          {shown.length === 0 ? (
            <Notice testId="library-no-match">
              <p>
                {query.trim() === ''
                  ? t('libraryWordsNoMatchFilters')
                  : filter !== 'all' || range !== 'any'
                    ? t('libraryWordsNoMatchQueryFilters', query.trim())
                    : t('libraryWordsNoMatch', query.trim())}
              </p>
            </Notice>
          ) : (
            <ul className="library-list" data-testid="library-list">
              {shown.map((word) => {
                const chat = chatCounts.get(word.wordKey) ?? 0;
                return (
                  <li key={word.wordKey} className="library-card">
                    <button
                      type="button"
                      className="library-item"
                      aria-current={word.wordKey === selectedKey ? 'true' : undefined}
                      data-testid="library-item"
                      data-word-key={word.wordKey}
                      onClick={() => setSelectedKey(word.wordKey)}
                    >
                      <span className="library-item__top">
                        <SourceTile word={word} />
                        <span className="library-item__text" dir="auto">
                          {word.text}
                        </span>
                      </span>
                      <span className="library-item__summary clavis-muted" dir="auto">
                        {word.meaning.summary}
                      </span>
                      <span className="library-item__foot">
                        <span className="library-chip">
                          {word.source.kind === 'pdf' ? t('libraryChipPdf') : t('libraryChipWeb')}
                        </span>
                        {chat > 0 ? (
                          <span className="library-item__chat">
                            <ChatIcon />
                            <span aria-hidden="true">{chat}</span>
                            <span className="clavis-sr-only">
                              {t('libraryCardChat', String(chat))}
                            </span>
                          </span>
                        ) : null}
                        <span className="library-item__open" aria-hidden="true">
                          <ArrowRightIcon />
                        </span>
                      </span>
                    </button>
                    <PronounceButton
                      word={word}
                      speaking={pronounce.speaking === word.wordKey}
                      onToggle={pronounce.toggle}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </nav>

        {selected === null ? null : (
          <section className="library-detail" aria-live="off">
            <Button className="clavis-button--icon library-back" onClick={close}>
              <ArrowLeftIcon />
              {t('libraryBack')}
            </Button>
            <WordDetail
              key={selected.wordKey}
              word={selected}
              onDelete={remove}
              speaking={pronounce.speaking === selected.wordKey}
              onPronounce={pronounce.toggle}
            />
          </section>
        )}
      </div>
      <LiveStatus message={message} />
    </div>
  );
}
