import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { PdfRef } from '../explanation/backend';
import { mountReaderSelection, type ReaderSelectionHandle } from './selection-toolbar';

/**
 * Each PDF owns its toolbar and lookup sessions. Replacing/closing it tears them down even when
 * focus or a selection inside the card would otherwise suppress selection-change dismissal.
 * Page/text-layer renders only reposition the current document's toolbar (zoom, resize).
 */
export function useReaderSelection(
  containerRef: RefObject<HTMLElement | null>,
  renderCount: number,
  documentKey: number | null,
  pdf?: () => PdfRef | null,
): { explainSelection: () => Promise<boolean> } {
  const handle = useRef<ReaderSelectionHandle | null>(null);
  const explainSelection = useCallback(
    () => handle.current?.explainCurrentSelection() ?? Promise.resolve(false),
    [],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // The empty reader still needs its background-message listener to answer keyboard commands.
    const mounted = mountReaderSelection(container, window, pdf);
    handle.current = mounted;
    return () => {
      mounted.stop();
      handle.current = null;
    };
  }, [containerRef, documentKey, pdf]);

  useEffect(() => {
    if (renderCount === 0) return;
    const frame = requestAnimationFrame(() => handle.current?.reposition());
    return () => cancelAnimationFrame(frame);
  }, [renderCount]);

  return { explainSelection };
}
