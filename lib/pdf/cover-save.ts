import { hasCover, putCover } from '../data/covers';
import type { PdfReaderController } from './controller';

/**
 * Keep a cover for the document the reader has open, once. Best effort and off the critical
 * path: any failure (no 2D canvas, a hostile page, a full disk) leaves the reader untouched.
 * `stillWanted` is false once the page moved on (another file, Clear all data).
 */
export async function ensureCover(
  controller: PdfReaderController,
  fingerprint: string,
  stillWanted: () => boolean,
): Promise<void> {
  try {
    if (!stillWanted() || (await hasCover(fingerprint))) return;
    const cover = await controller.renderCover();
    if (cover === null || !stillWanted() || controller.documentId !== fingerprint) return;
    await putCover(fingerprint, cover);
  } catch {
    // A missing cover only means the card shows the PDF icon.
  }
}
