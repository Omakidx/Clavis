import { useEffect, useRef, useState, type RefObject } from 'react';
import { onDataChanged } from '../../lib/data/channel';
import { createIdbHighlightStore } from '../../lib/data/highlights';
import { kickSync } from '../../lib/data/kick';
import { getWord } from '../../lib/data/words';
import { wordKey } from '../../shared/api-contract/words';
import type { PdfReaderController } from '../../lib/pdf/controller';
import {
  HIGHLIGHT_COLORS,
  type HighlightColor,
  type ReaderHighlight,
} from '../../lib/pdf/highlights';
import {
  captureReaderTextSelection,
  readerTextRange,
  type ReaderTextSelection,
} from '../../lib/pdf/reader-text';
import { t, type MessageKey } from '../../lib/i18n';
import './highlights.css';
import { useReaderTextVersion } from './useReaderTextVersion';

interface Props {
  controller: PdfReaderController;
  containerRef: RefObject<HTMLDivElement | null>;
  renderCount: number;
  documentKey: number;
  /** Explain the current DOM selection (the reader's toolbar path); resolves false when nothing showed. */
  onLookup?: () => Promise<boolean>;
  /** Read the document aloud from this place on. */
  onReadFrom?: (page: number, offset: number) => void;
}

/** What the panel shows for one mark: its words (read from the page, never stored) and a saved meaning. */
interface Excerpt {
  text: string;
  meaning: string | null;
}

/** Longer marks are passages, not words: no saved-word lookup for them. */
const MAX_LOOKUP_CHARS = 200;

const colorLabels: Record<HighlightColor, MessageKey> = {
  yellow: 'readerHighlightYellow',
  green: 'readerHighlightGreen',
  blue: 'readerHighlightBlue',
  pink: 'readerHighlightPink',
};

/** Local annotations never modify the PDF or its text layer. Only offsets and colors are saved. */
export function ReaderHighlights({
  controller,
  containerRef,
  renderCount,
  documentKey,
  onLookup,
  onReadFrom,
}: Props) {
  const [store] = useState(() => createIdbHighlightStore());
  const [marks, setMarks] = useState<ReaderHighlight[]>([]);
  const [excerpts, setExcerpts] = useState<Map<string, Excerpt>>(() => new Map());
  const [wordsVersion, setWordsVersion] = useState(0);
  const [selection, setSelection] = useState<ReaderTextSelection[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);
  const [status, setStatus] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(
    () =>
      typeof window.matchMedia !== 'function' || window.matchMedia('(min-width: 49rem)').matches,
  );
  const generation = useRef(0);
  const pendingNavigation = useRef<ReaderHighlight | null>(null);
  const pendingLookup = useRef(false);
  const [paintVersion, setPaintVersion] = useState(0);
  const documentId = controller.documentId;
  const textVersion = useReaderTextVersion(containerRef);
  const count = selection.reduce((total, range) => total + range.end - range.start, 0);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(min-width: 49rem)');
    const resize = () => setExpanded(query.matches);
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const turn = ++generation.current;
    if (documentId) {
      void store
        .list(documentId)
        .then((saved) => {
          if (active && turn === generation.current && revision === 0) setMarks(saved);
        })
        .catch(() => {
          if (active) setError('readerHighlightsLoadError');
        });
    }
    // Another reader tab (or this one) changed the marks: read them again (design 7.3).
    const stopListening = onDataChanged(() => {
      if (!active || !documentId) return;
      revision++;
      void store
        .list(documentId)
        .then((saved) => {
          if (active) setMarks(saved);
        })
        .catch(() => undefined);
    }, ['highlights']);
    return () => {
      active = false;
      generation.current = turn + 1;
      pendingNavigation.current = null;
      stopListening();
    };
  }, [documentId, documentKey, store]);

  useEffect(() => {
    const stop = onDataChanged(() => setWordsVersion((version) => version + 1), ['words']);
    return stop;
  }, []);

  useEffect(() => {
    let active = true;
    const pages = Array.from(new Set(marks.map((mark) => mark.page)));
    void (async () => {
      const models = new Map(
        await Promise.all(
          pages.map(async (page) => [page, await controller.readPageText(page)] as const),
        ),
      );
      const next = new Map<string, Excerpt>();
      await Promise.all(
        marks.map(async (mark) => {
          const model = models.get(mark.page);
          if (!model || mark.end > model.text.length) return;
          const text = model.text.slice(mark.start, mark.end).replace(/\s+/gu, ' ').trim();
          if (text === '') return;
          let meaning: string | null = null;
          if (text.length <= MAX_LOOKUP_CHARS) {
            const saved = await getWord(await wordKey(text)).catch(() => undefined);
            meaning = saved?.meaning.summary ?? null;
          }
          next.set(mark.id, { text, meaning });
        }),
      );
      if (active) setExcerpts(next);
    })().catch(() => {
      /* A closing PDF invalidates its worker before React unmounts. */
    });
    return () => {
      active = false;
    };
  }, [controller, marks, documentKey, wordsVersion]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let sequence = 0;
    const capture = () => {
      const turn = ++sequence;
      void captureReaderTextSelection(container, (page) => controller.readPageText(page))
        .then((ranges) => {
          if (turn === sequence) setSelection(ranges);
        })
        .catch(() => {
          if (turn === sequence) setSelection([]);
        });
    };
    container.ownerDocument.addEventListener('selectionchange', capture);
    return () => {
      sequence++;
      container.ownerDocument.removeEventListener('selectionchange', capture);
    };
  }, [controller, containerRef, documentKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof Highlight === 'undefined' || !globalThis.CSS?.highlights) return;
    let active = true;
    const groups = new Map<HighlightColor, Range[]>(HIGHLIGHT_COLORS.map((color) => [color, []]));
    const paint = async () => {
      const visible = new Set(
        Array.from(
          container.querySelectorAll<HTMLElement>('.page[data-page-number] .textLayer'),
        ).map((layer) => Number(layer.closest<HTMLElement>('.page')?.dataset['pageNumber'])),
      );
      const models = new Map(
        await Promise.all(
          Array.from(visible, async (page) => [page, await controller.readPageText(page)] as const),
        ),
      );
      if (!active) return;
      for (const mark of marks) {
        const model = models.get(mark.page);
        if (!model || mark.end > model.text.length) continue;
        const range = readerTextRange(container, model, mark.start, mark.end);
        if (range) groups.get(mark.color)?.push(range);
      }
      for (const [color, ranges] of groups)
        CSS.highlights.set(`clavis-pdf-mark-${color}`, new Highlight(...ranges));
      const pending = pendingNavigation.current;
      const model = pending ? models.get(pending.page) : null;
      if (pending && model) {
        const range = readerTextRange(container, model, pending.start, pending.end);
        if (range) {
          range.startContainer.parentElement?.scrollIntoView({
            block: 'center',
            behavior: 'instant',
          });
          pendingNavigation.current = null;
          if (pendingLookup.current) {
            // Look up: select the marked words, then run Explain for that selection.
            pendingLookup.current = false;
            const selection = container.ownerDocument.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
            void onLookup?.();
          }
        }
      }
    };
    void paint().catch(() => {
      /* A closing PDF invalidates its worker before React unmounts. */
    });
    return () => {
      active = false;
      for (const color of HIGHLIGHT_COLORS) CSS.highlights.delete(`clavis-pdf-mark-${color}`);
    };
  }, [containerRef, controller, marks, renderCount, paintVersion, textVersion, onLookup]);

  const mutate = async (task: (id: string) => Promise<ReaderHighlight[]>, saved = false) => {
    if (!documentId || busy) return;
    const turn = generation.current;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const next = await task(documentId);
      if (turn !== generation.current) return;
      setMarks(next);
      void kickSync();
      if (saved) setStatus('readerHighlightsSaved');
    } catch (reason) {
      if (turn === generation.current)
        setError(
          reason instanceof Error && reason.message === 'highlight-limit'
            ? 'readerHighlightsLimit'
            : 'readerHighlightsError',
        );
    } finally {
      if (turn === generation.current) setBusy(false);
    }
  };

  const add = (color: HighlightColor) => {
    if (!selection.length) return;
    const next = selection.map((range) => ({
      ...range,
      id: crypto.randomUUID(),
      color,
      createdAt: Date.now(),
    }));
    void mutate((id) => store.add(id, next), true);
  };

  const navigate = (mark: ReaderHighlight, lookup = false) => {
    pendingNavigation.current = mark;
    pendingLookup.current = lookup;
    controller.goToPage(mark.page);
    setPaintVersion((version) => version + 1);
  };

  return (
    <aside className="reader-highlights" aria-label={t('readerHighlightsTitle')}>
      <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>
          <span>{t('readerHighlightsTitle')}</span>
          <span className="reader-highlights__count">
            {t('readerHighlightsCount', String(marks.length))}
          </span>
        </summary>
        <div className="reader-highlights__body">
          <p className="reader-highlights__hint">{t('readerHighlightsHint')}</p>
          <div
            className="reader-highlights__palette"
            role="group"
            aria-label={t('readerHighlightsTitle')}
          >
            {HIGHLIGHT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`reader-swatch reader-swatch--${color}`}
                aria-label={t(colorLabels[color])}
                title={t(colorLabels[color])}
                disabled={!documentId || selection.length === 0 || busy}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => add(color)}
              >
                <span aria-hidden="true" />
              </button>
            ))}
          </div>
          {count ? (
            <p className="reader-highlights__hint">
              {t('readerHighlightsSelection', String(count))}
            </p>
          ) : null}
          {!documentId ? <p role="status">{t('readerHighlightsUnavailable')}</p> : null}
          {marks.length ? (
            <ol className="reader-highlights__list">
              {marks.map((mark) => {
                const excerpt = excerpts.get(mark.id);
                const canLookup =
                  onLookup !== undefined &&
                  excerpt !== undefined &&
                  excerpt.text.length <= MAX_LOOKUP_CHARS;
                return (
                  <li key={mark.id} className={`reader-mark reader-mark--${mark.color}`}>
                    <button
                      type="button"
                      className="reader-highlights__location"
                      onClick={() => void navigate(mark)}
                      aria-label={t('readerHighlightGoTo', String(mark.page))}
                      title={t('readerHighlightLocation', [
                        String(mark.page),
                        String(mark.start + 1),
                        String(mark.end),
                      ])}
                    >
                      <span className="reader-mark__text" dir="auto">
                        {excerpt?.text ?? t('readerHighlightPage', String(mark.page))}
                      </span>
                      {excerpt?.meaning ? (
                        <span className="reader-mark__meaning" dir="auto">
                          {excerpt.meaning}
                        </span>
                      ) : null}
                    </button>
                    <span className="reader-mark__foot">
                      <span className="reader-mark__page">
                        {t('readerHighlightPage', String(mark.page))}
                      </span>
                      <span className="reader-mark__actions">
                        {onReadFrom ? (
                          <button
                            type="button"
                            className="reader-mark__listen"
                            aria-label={t('readerHighlightListen', String(mark.page))}
                            title={t('readerHighlightListenShort')}
                            onClick={() => {
                              navigate(mark);
                              onReadFrom(mark.page, mark.start);
                            }}
                          >
                            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <path d="M8 5.5a1 1 0 0 1 1.53-.85l9.5 6.5a1 1 0 0 1 0 1.7l-9.5 6.5A1 1 0 0 1 8 18.5v-13Z" />
                            </svg>
                          </button>
                        ) : null}
                        {canLookup && !excerpt.meaning ? (
                          <button
                            type="button"
                            className="reader-mark__lookup"
                            disabled={busy}
                            aria-label={t('readerHighlightLookupLabel', excerpt.text)}
                            title={t('readerHighlightLookup')}
                            onClick={() => void navigate(mark, true)}
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <circle cx="11" cy="11" r="7" />
                              <path d="m16.5 16.5 4 4" />
                            </svg>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="reader-highlights__remove"
                          disabled={busy}
                          aria-label={t('readerHighlightRemove', String(mark.page))}
                          onClick={() => void mutate((id) => store.remove(id, mark.id))}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            aria-hidden="true"
                          >
                            <path d="m7 7 10 10M17 7 7 17" strokeLinecap="round" />
                          </svg>
                        </button>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="reader-highlights__empty">{t('readerHighlightsEmpty')}</p>
          )}
          {marks.length ? (
            <button
              type="button"
              className="clavis-button reader-highlights__clear"
              disabled={busy}
              onClick={() =>
                void mutate(async (id) => {
                  await store.clear(id);
                  return [];
                })
              }
            >
              {t('readerHighlightsClear')}
            </button>
          ) : null}
          <p className="reader-highlights__local">{t('readerHighlightsLocal')}</p>
          <div role="status" className="reader-highlights__status">
            {status ? t(status) : ''}
          </div>
          {error ? (
            <p role="alert" className="reader-highlights__error">
              {t(error)}
            </p>
          ) : null}
        </div>
      </details>
    </aside>
  );
}
