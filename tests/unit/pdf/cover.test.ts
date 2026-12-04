import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteDatabase } from '../../../lib/data/db';
import { hasCover, listCovers } from '../../../lib/data/covers';
import { saveProgress } from '../../../lib/data/documents';
import { ensureCover } from '../../../lib/pdf/cover-save';
import type { PdfReaderController } from '../../../lib/pdf/controller';

const FP = 'c'.repeat(64);
const out = { signedIn: () => Promise.resolve(false) };
const image = { blob: new Blob([new Uint8Array(200)]), width: 240, height: 320 };

function controller(over: Partial<{ id: string | null; cover: typeof image | null }> = {}) {
  const renderCover = vi.fn(() => Promise.resolve(over.cover === undefined ? image : over.cover));
  return {
    controller: {
      documentId: over.id === undefined ? FP : over.id,
      renderCover,
    } as unknown as PdfReaderController,
    renderCover,
  };
}

beforeEach(async () => {
  await deleteDatabase().catch(() => undefined);
  await saveProgress(
    FP,
    { title: 'Doc', pageCount: 2, fileBytes: 9, lastPage: 1, pageOffset: 0 },
    out,
  );
});

describe('ensureCover (reader hook)', () => {
  it('stores the cover once and does not draw it again', async () => {
    const { controller: c, renderCover } = controller();
    await ensureCover(c, FP, () => true);
    expect(await hasCover(FP)).toBe(true);
    await ensureCover(c, FP, () => true);
    expect(renderCover).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the page moved on, the document changed, or nothing could be drawn', async () => {
    const gone = controller();
    await ensureCover(gone.controller, FP, () => false);
    expect(gone.renderCover).not.toHaveBeenCalled();
    await ensureCover(controller({ id: 'd'.repeat(64) }).controller, FP, () => true);
    await ensureCover(controller({ cover: null }).controller, FP, () => true);
    expect(await listCovers()).toEqual([]);
  });

  it('never throws, even if drawing fails', async () => {
    const failing = {
      documentId: FP,
      renderCover: () => Promise.reject(new Error('canvas lost')),
    } as unknown as PdfReaderController;
    await expect(ensureCover(failing, FP, () => true)).resolves.toBeUndefined();
  });
});
