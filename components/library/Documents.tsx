import { useEffect, useState } from 'react';
import { FEATURES } from '../../lib/config/constants';
import { listCovers, pruneCovers } from '../../lib/data/covers';
import { countHighlightsByDocument, deleteDocument, listDocuments } from '../../lib/data/documents';
import type { LocalDocument } from '../../lib/data/db';
import { kickSync } from '../../lib/data/kick';
import { t } from '../../lib/i18n';
import { documentClient } from '../../lib/ui-client/document-client';
import { openExtensionPage, openReaderDocument } from '../../lib/ui-client/navigation';
import { useAccountStatus } from '../../lib/ui-client/use-account-status';
import { DeleteIcon, PdfIcon } from '../common/Icons';
import { Button, LiveStatus } from '../common/ui';
import { ConfirmDialog } from './ConfirmDialog';
import { useLocalData } from './data';
import { ArrowRightIcon, CloudIcon, HighlighterIcon } from './LibraryIcons';

const WATCH = ['documents', 'highlights', 'covers'] as const;

async function readDocuments(): Promise<{
  documents: LocalDocument[];
  marks: Map<string, number>;
  covers: Map<string, Blob>;
}> {
  const [documents, marks, stored] = await Promise.all([
    listDocuments(),
    countHighlightsByDocument(),
    listCovers().catch(() => []),
  ]);
  const known = new Set(documents.map((doc) => doc.fingerprint));
  // A cover whose document is gone (deleted by another device) is cleared away; never an error here.
  if (stored.some((cover) => !known.has(cover.fingerprint))) void pruneCovers().catch(() => 0);
  const covers = new Map(
    stored.filter((cover) => known.has(cover.fingerprint)).map((c) => [c.fingerprint, c.blob]),
  );
  return { documents, marks, covers };
}

/** Object URLs for the stored covers (device-only images), released when they change or the list closes. */
function useCoverUrls(covers: ReadonlyMap<string, Blob> | undefined): ReadonlyMap<string, string> {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    const made = new Map<string, string>();
    for (const [fingerprint, blob] of covers ?? [])
      made.set(fingerprint, URL.createObjectURL(blob));
    // Set from a microtask: the URLs are made here (an effect) and revoked in the cleanup below.
    let current = true;
    void Promise.resolve().then(() => {
      if (current) setUrls(made);
    });
    return () => {
      current = false;
      for (const url of made.values()) URL.revokeObjectURL(url);
    };
  }, [covers]);
  return urls;
}

const titleOf = (doc: LocalDocument): string => doc.title ?? t('libraryDocUntitled');

/** Where the reader stopped, as a sentence; documents with marks only say so. */
function progressText(doc: LocalDocument): string {
  if (doc.lastPage === null) return t('libraryDocNoProgress');
  return doc.pageCount === null
    ? t('libraryDocProgressPage', String(doc.lastPage))
    : t('libraryDocProgress', [String(doc.lastPage), String(doc.pageCount)]);
}

const MB = 1024 * 1024;
const megabytes = (bytes: number): string =>
  `${(bytes / MB).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;

/** The PDFs read in the reader, most recent first: where the reader stopped, highlights, remove. */
export function Documents() {
  const { state } = useLocalData(readDocuments, WATCH);
  const coverUrls = useCoverUrls(state.status === 'ready' ? state.data.covers : undefined);
  const [removing, setRemoving] = useState<LocalDocument | null>(null);
  const [removingFile, setRemovingFile] = useState<LocalDocument | null>(null);
  const [message, setMessage] = useState('');
  // Cloud state (design 7.7) shows only in a build with accounts, signed in.
  const account = useAccountStatus();
  const cloud =
    FEATURES.accountSync && account.state.status === 'ready' && account.state.data.signedIn;

  if (state.status === 'loading') return <p className="clavis-muted">{t('libraryLoading')}</p>;
  if (state.status === 'error') {
    return (
      <div role="alert" className="clavis-notice clavis-notice--danger">
        <p>{t('libraryLoadError')}</p>
      </div>
    );
  }
  const { documents, marks } = state.data;
  if (documents.length === 0) {
    return (
      <section className="library-empty" data-testid="library-docs-empty">
        <span className="library-tile library-tile--lg" aria-hidden="true">
          <PdfIcon />
        </span>
        <h2>{t('libraryDocsEmptyTitle')}</h2>
        <p>{t('libraryDocsEmptyBody')}</p>
      </section>
    );
  }

  const answer = (confirmed: boolean): void => {
    const doc = removing;
    setRemoving(null);
    if (!confirmed || doc === null) return;
    void deleteDocument(doc.fingerprint).then(
      () => {
        void kickSync();
        setMessage(t('libraryDocDeleted', titleOf(doc)));
      },
      () => setMessage(t('libraryDeleteFailed')),
    );
  };

  const answerFile = (confirmed: boolean): void => {
    const doc = removingFile;
    setRemovingFile(null);
    if (!confirmed || doc === null) return;
    void documentClient.removeFile(doc.fingerprint).then((result) => {
      setMessage(result.ok ? t('libraryDocFileRemoved', titleOf(doc)) : result.error.message);
    });
  };
  // The server's count (reservations and the account's own quota included); no bar without it.
  const usage = account.state.status === 'ready' ? (account.state.data.usage ?? null) : null;

  return (
    <div className="library-docs">
      <div className="library-docs__head">
        <p className="clavis-muted library-docs__note">{t('libraryDocsNote')}</p>
        <p className="clavis-muted library-count" data-testid="library-docs-count">
          {t('libraryDocsCount', String(documents.length))}
        </p>
      </div>
      {cloud && usage !== null ? (
        <div className="library-quota" data-testid="library-quota">
          <span className="library-tile" aria-hidden="true">
            <CloudIcon />
          </span>
          <label htmlFor="library-quota-bar">{t('libraryQuotaLabel')}</label>
          <progress
            id="library-quota-bar"
            max={Math.max(usage.storageQuotaBytes, 1)}
            value={Math.min(usage.storageUsedBytes, Math.max(usage.storageQuotaBytes, 1))}
          />
          <span className="clavis-muted">
            {t('libraryQuotaUsed', [
              megabytes(usage.storageUsedBytes),
              megabytes(usage.storageQuotaBytes),
            ])}
          </span>
        </div>
      ) : null}
      <ul
        className="library-doclist"
        aria-label={t('libraryDocsListLabel')}
        data-testid="library-doclist"
      >
        {documents.map((doc) => {
          const stored = cloud && doc.storageState === 'stored';
          const percent =
            doc.lastPage !== null && doc.pageCount !== null && doc.pageCount > 0
              ? Math.min(100, Math.round((doc.lastPage / doc.pageCount) * 100))
              : null;
          return (
            <li key={doc.fingerprint} className="library-doc" data-testid="library-doc">
              <div className="library-cover" aria-hidden="true" data-testid="library-doc-cover">
                {coverUrls.get(doc.fingerprint) === undefined ? (
                  <span className="library-cover__fallback">
                    <PdfIcon />
                  </span>
                ) : (
                  <img
                    className="library-cover__img"
                    src={coverUrls.get(doc.fingerprint)}
                    alt=""
                    loading="lazy"
                    draggable={false}
                  />
                )}
              </div>
              <div className="library-doc__main">
                <h2 className="library-doc__title" dir="auto">
                  {titleOf(doc)}
                </h2>
                <p className="library-doc__meta clavis-muted">
                  <span>{progressText(doc)}</span>
                  <span className="library-doc__marks">
                    <HighlighterIcon />
                    {t('libraryDocHighlights', String(marks.get(doc.fingerprint) ?? 0))}
                  </span>
                  <span>
                    {t(
                      'libraryDocLastRead',
                      new Date(doc.clientModifiedAt).toLocaleDateString(undefined, {
                        dateStyle: 'medium',
                      }),
                    )}
                  </span>
                  {cloud ? (
                    <span
                      className={`library-badge${stored ? ' library-badge--stored' : ''}`}
                      data-testid="library-doc-cloud"
                      data-state={doc.storageState}
                    >
                      {stored ? <CloudIcon /> : null}
                      {stored ? t('libraryDocCloudStored') : t('libraryDocCloudNone')}
                    </span>
                  ) : null}
                </p>
                {percent === null ? null : (
                  <div
                    className="library-bar"
                    role="progressbar"
                    aria-label={t('libraryDocProgressLabel')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                  >
                    <span className="library-bar__fill" style={{ width: `${percent}%` }} />
                  </div>
                )}
              </div>
              <div className="clavis-actions library-doc__actions">
                <Button
                  className="clavis-button--icon"
                  aria-label={t('libraryDocOpenLabel', titleOf(doc))}
                  data-testid="library-doc-open"
                  onClick={() =>
                    stored ? openReaderDocument(doc.fingerprint) : openExtensionPage('/reader.html')
                  }
                >
                  {stored ? t('libraryDocOpenCloud') : t('libraryDocOpen')}
                  <ArrowRightIcon />
                </Button>
                {stored ? (
                  <Button
                    data-testid="library-doc-remove-file"
                    aria-label={t('libraryDocRemoveFileLabel', titleOf(doc))}
                    onClick={() => setRemovingFile(doc)}
                  >
                    {t('libraryDocRemoveFile')}
                  </Button>
                ) : null}
                <Button
                  variant="danger"
                  className="clavis-button--icon"
                  data-testid="library-doc-delete"
                  aria-label={t('libraryDocDeleteLabel', titleOf(doc))}
                  onClick={() => setRemoving(doc)}
                >
                  <DeleteIcon />
                  {t('libraryDocDelete')}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {removing === null ? null : (
        <ConfirmDialog
          danger
          title={t('libraryDocDeleteTitle', titleOf(removing))}
          body={t('libraryDocDeleteBody')}
          confirmLabel={t('libraryDeleteConfirm')}
          onAnswer={answer}
        />
      )}
      {removingFile === null ? null : (
        <ConfirmDialog
          danger
          title={t('libraryDocRemoveFileTitle', titleOf(removingFile))}
          body={t('libraryDocRemoveFileBody')}
          confirmLabel={t('libraryDocRemoveFile')}
          onAnswer={answerFile}
        />
      )}
      <LiveStatus message={message} />
    </div>
  );
}
