import type { PDFDocumentProxy } from 'pdfjs-dist';

/**
 * A small first-page image for the library's Documents list. Drawn from the document the reader
 * already holds, so no PDF bytes are read again. Loaded on demand (dynamic import from the
 * controller) because the reader does not need it to show a page.
 */

/** Width of a cover in pixels: sharp enough for a card, small enough to stay near 20 KB. */
export const COVER_WIDTH = 240;
/** Tallest cover kept: a very long page is cut to this many times the width. */
const MAX_ASPECT = 1.6;
const QUALITIES = [0.7, 0.5] as const;
/** PDF.js `AnnotationMode.DISABLE`: no form fields or link boxes on a cover. */
const NO_ANNOTATIONS = 0;

export interface CoverImage {
  blob: Blob;
  width: number;
  height: number;
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/** Page 1 as a compact WebP (JPEG where WebP is not available), or null if it cannot be drawn. */
export async function renderCover(
  doc: PDFDocumentProxy,
  width: number = COVER_WIDTH,
): Promise<CoverImage | null> {
  const page = await doc.getPage(1);
  try {
    const natural = page.getViewport({ scale: 1 });
    if (!(natural.width > 0) || !(natural.height > 0)) return null;
    const viewport = page.getViewport({ scale: width / natural.width });
    const height = Math.min(Math.round(viewport.height), Math.round(width * MAX_ASPECT));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (context === null) return null;
    await page.render({
      canvas,
      canvasContext: context,
      viewport,
      background: '#ffffff',
      annotationMode: NO_ANNOTATIONS,
    }).promise;
    for (const type of ['image/webp', 'image/jpeg']) {
      for (const quality of QUALITIES) {
        const blob = await encode(canvas, type, quality);
        if (blob !== null && blob.type === type && blob.size > 0 && blob.size <= 40 * 1024) {
          return { blob, width: canvas.width, height: canvas.height };
        }
      }
    }
    return null;
  } finally {
    page.cleanup();
  }
}
