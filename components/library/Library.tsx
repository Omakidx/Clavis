import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { listDocuments } from '../../lib/data/documents';
import { kickSync } from '../../lib/data/kick';
import { listWords } from '../../lib/data/words';
import { t } from '../../lib/i18n';
import { FEATURES } from '../../lib/config/constants';
import { openExtensionPage } from '../../lib/ui-client/navigation';
import { useAccountStatus } from '../../lib/ui-client/use-account-status';
import { syncLine } from '../account/sync-line';
import { BookmarkIcon, PdfIcon, SyncIcon } from '../common/Icons';
import { Button } from '../common/ui';
import '../common/page.css';
import { useLocalData } from './data';
import { Documents } from './Documents';
import { SavedWords } from './SavedWords';
import './library.css';

type Tab = 'words' | 'documents';
const TABS: readonly Tab[] = ['words', 'documents'];

/** `/library.html#documents` opens the documents tab (the popup's Library button). */
export function tabFromHash(hash: string): Tab {
  return hash.replace(/^#/, '') === 'documents' ? 'documents' : 'words';
}

const ICONS: Record<Tab, ReactNode> = {
  words: <BookmarkIcon />,
  documents: <PdfIcon />,
};

/** Where the library's data lives: this device only, or also the account (with its last sync). */
function LibraryNote() {
  const account = useAccountStatus();
  const status = account.state.status === 'ready' ? account.state.data : null;
  if (!FEATURES.accountSync || status === null || !status.enabled) {
    return <p className="clavis-muted library-header__note">{t('libraryLocalNote')}</p>;
  }
  if (status.signedIn) {
    return (
      <p className="clavis-muted library-header__note library-sync" data-testid="library-sync-note">
        <span className="library-sync__icon" aria-hidden="true">
          <SyncIcon />
        </span>
        {t('libraryAccountNote')} {syncLine(status.sync)}
      </p>
    );
  }
  return (
    <p className="clavis-muted library-header__note" data-testid="library-sync-note">
      {t('libraryLocalNote')}{' '}
      <Button
        variant="link"
        className="clavis-inline-link"
        onClick={() => openExtensionPage('/options.html', 'section-account')}
      >
        {t('librarySignInLink')}
      </Button>
    </p>
  );
}

const countWords = async (): Promise<number> => (await listWords()).length;
const countDocuments = async (): Promise<number> => (await listDocuments()).length;

/**
 * The library (docs/clavis-sync-design.md 7.7): saved words with their meaning, source and chat,
 * and the documents read in the reader. Reads IndexedDB directly; writes that need the Groq key go
 * through the background. Works signed out, with everything on this device.
 * Layout: a section nav on the left (a top tab bar when narrow) and the section beside it.
 */
export function Library() {
  const [tab, setTab] = useState<Tab>(() => tabFromHash(window.location.hash));
  const buttons = useRef(new Map<Tab, HTMLButtonElement>());
  const words = useLocalData(countWords, ['words'] as const);
  const documents = useLocalData(countDocuments, ['documents'] as const);

  useEffect(() => {
    document.title = t('libraryTitle');
  }, []);

  // Opening the library pulls other devices' changes (design 4.7); a no-op signed out.
  useEffect(() => {
    void kickSync(true);
  }, []);

  const onKeyDown = (event: KeyboardEvent): void => {
    const index = TABS.indexOf(tab);
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (index + TABS.length - 1) % TABS.length;
    } else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    else return;
    event.preventDefault();
    const target = TABS[next];
    if (target === undefined) return;
    setTab(target);
    buttons.current.get(target)?.focus();
  };

  const label = (id: Tab): string => t(id === 'words' ? 'libraryTabWords' : 'libraryTabDocuments');
  const countOf = (id: Tab): number | null => {
    const state = id === 'words' ? words.state : documents.state;
    return state.status === 'ready' ? state.data : null;
  };

  return (
    <main className="clavis-page clavis-page--wide library-page">
      <header className="library-header">
        <h1 className="library-header__title">{t('libraryTitle')}</h1>
        <LibraryNote />
      </header>
      <div className="library-shell">
        <div
          className="library-side"
          role="tablist"
          aria-label={t('libraryTabsLabel')}
          onKeyDown={onKeyDown}
        >
          {TABS.map((id) => {
            const count = countOf(id);
            return (
              <button
                key={id}
                ref={(element) => {
                  if (element) buttons.current.set(id, element);
                  else buttons.current.delete(id);
                }}
                type="button"
                role="tab"
                id={`library-tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`library-panel-${id}`}
                tabIndex={tab === id ? 0 : -1}
                className="library-tab"
                data-testid={`library-tab-${id}`}
                onClick={() => setTab(id)}
              >
                <span className="library-tab__icon" aria-hidden="true">
                  {ICONS[id]}
                </span>
                <span className="library-tab__label">{label(id)}</span>
                {count === null ? null : (
                  <span className="library-tab__count" aria-hidden="true">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div
          role="tabpanel"
          id={`library-panel-${tab}`}
          aria-labelledby={`library-tab-${tab}`}
          className="library-panel"
        >
          {tab === 'words' ? <SavedWords /> : <Documents />}
        </div>
      </div>
    </main>
  );
}
