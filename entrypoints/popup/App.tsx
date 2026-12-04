import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { Button, ErrorNotice, LiveStatus, Notice } from '../../components/common/ui';
import { syncLine } from '../../components/account/sync-line';
import {
  BookmarkIcon,
  ExplainIcon,
  LibraryIcon,
  PdfIcon,
  SignInIcon,
  SyncIcon,
} from '../../components/common/Icons';
import { Page } from '../../components/common/Page';
import { SiteAccessHelp } from '../../components/settings/SiteAccessHelp';
import { FEATURES } from '../../lib/config/constants';
import { t } from '../../lib/i18n';
import { injectTabMessage, type InjectResult } from '../../lib/site-access/messages';
import { useSiteAccess } from '../../lib/site-access/use-site-access';
import { accountApi } from '../../lib/ui-client/account-api';
import { api } from '../../lib/ui-client/api';
import { useAccountStatus } from '../../lib/ui-client/use-account-status';
import {
  openExtensionPage,
  openSettingsAt,
  openSettingsPage,
} from '../../lib/ui-client/navigation';
import { useResource } from '../../lib/ui-client/use-resource';
import { GROQ_STATUS, isPdfTabUrl } from './status';
import './popup.css';

function openReader() {
  openExtensionPage('/reader.html');
  window.close();
}

/** The library: saved words by default, the documents tab for "Library". */
function openLibrary(tab?: 'documents') {
  openExtensionPage('/library.html', tab);
  window.close();
}

function openSettings() {
  openSettingsPage();
  window.close();
}

/** Settings at one section; the popup closes because the page it opens takes over. */
function openSection(section: Parameters<typeof openSettingsAt>[0]) {
  openSettingsAt(section);
  window.close();
}

function openSetup() {
  openExtensionPage('/onboarding.html');
  window.close();
}

/** Popup account row (design 7.7): who is signed in, or the way to sign in. Only where accounts are on. */
function AccountRow() {
  const status = useAccountStatus();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const data = status.state.status === 'ready' ? status.state.data : null;
  if (data === null) return null;

  async function signIn() {
    setBusy(true);
    setFailed(false);
    const result = await accountApi.signIn();
    setBusy(false);
    // Cancelling is not a failure.
    setFailed(!result.ok && result.error.code !== 'CANCELLED');
    status.refresh();
  }

  async function syncNow() {
    setBusy(true);
    await accountApi.syncNow();
    setBusy(false);
    status.refresh();
  }

  return (
    <section
      className="clavis-popup__account"
      aria-label={t('popupAccountLabel')}
      data-testid="popup-account"
    >
      {data.signedIn ? (
        <>
          <p data-testid="popup-account-email">
            {t('accountSignedInAs', data.email ?? data.displayName ?? '')}
          </p>
          <div className="clavis-popup__sync">
            <p>{syncLine(data.sync)}</p>
            <Button
              variant="info"
              className="clavis-button--icon-only"
              aria-label={t('popupAccountSyncNow')}
              title={t('popupAccountSyncNow')}
              disabled={busy || data.sync.state === 'syncing'}
              onClick={() => void syncNow()}
            >
              <SyncIcon />
            </Button>
          </div>
        </>
      ) : (
        <>
          <Button
            variant="info"
            className="clavis-button--icon"
            disabled={busy}
            onClick={() => void signIn()}
            data-testid="popup-account-sign-in"
          >
            <SignInIcon />
            {busy ? t('accountSigningIn') : t('popupAccountSignIn')}
          </Button>
          <p className="clavis-popup__hint">{t('popupSyncHint')}</p>
          {failed ? (
            <LiveStatus message={t('errSignInFailed')} tone="warning" role="alert" />
          ) : null}
        </>
      )}
    </section>
  );
}

/** Each popup action has its own icon and colour (popup.css). */
const POPUP_BTN = {
  explain: 'clavis-button--icon clavis-popup__btn clavis-popup__btn--explain',
  pdf: 'clavis-button--icon clavis-popup__btn clavis-popup__btn--pdf',
  words: 'clavis-button--icon clavis-popup__btn clavis-popup__btn--words',
  library: 'clavis-button--icon clavis-popup__btn clavis-popup__btn--library',
} as const;

type InjectState = 'idle' | 'busy' | 'no-selection' | 'restricted' | 'no-access' | 'failed';

/**
 * Toolbar-icon fallback (FR-018). The action has a popup, so `action.onClicked`
 * never fires; opening the popup is the user gesture that grants `activeTab`
 * for the current tab, and this button then asks the background to inject.
 */
async function explainOnThisPage(): Promise<InjectState> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return 'failed';
  const reply = (await browser.runtime.sendMessage(injectTabMessage(tab.id, tab.url))) as
    InjectResult | undefined;
  if (reply === undefined) return 'failed';
  if (reply.ok) return reply.shown ? 'idle' : 'no-selection';
  return reply.reason === 'restricted' || reply.reason === 'no-access' ? reply.reason : 'failed';
}

const INJECT_MESSAGE = {
  'no-selection': 'popupInjectNoSelection',
  restricted: 'popupInjectRestricted',
  'no-access': 'popupInjectNoAccess',
  failed: 'popupInjectFailed',
} as const;

/** Address of the tab the popup was opened on (readable under `activeTab`), when it can be read. */
function useActiveTabUrl(): string | undefined {
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    let alive = true;
    browser.tabs.query({ active: true, currentWindow: true }).then(
      ([tab]) => {
        if (alive) setUrl(tab?.url);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  return url;
}

/**
 * Compact status: is Groq ready, is website access on, and the buttons people need most. What
 * is not working says so here and has one button that fixes it (no key, key rejected), a tab
 * that is a PDF in Chrome's own viewer points to the Clavis reader, and without website access
 * the other ways to use Clavis are one click away.
 */
export function App() {
  const { status } = useSiteAccess();
  const ai = useResource(api.getAiStatus);
  const [inject, setInject] = useState<InjectState>('idle');
  const injecting = useRef(false);
  const onPdfTab = isPdfTabUrl(useActiveTabUrl());

  function onExplainHere() {
    if (injecting.current) return;
    injecting.current = true;
    setInject('busy');
    explainOnThisPage().then(
      (next) => {
        injecting.current = false;
        setInject(next);
        if (next === 'idle') window.close();
      },
      () => {
        injecting.current = false;
        setInject('failed');
      },
    );
  }

  const aiState = ai.state;
  const groq = aiState.status === 'ready' ? GROQ_STATUS[aiState.data.state] : null;
  const fixVariant = onPdfTab ? 'default' : 'primary';
  const fixAction =
    groq?.action === 'connect' ? (
      <Button variant={fixVariant} onClick={() => openSection('key')}>
        {t('uiConnectGroq')}
      </Button>
    ) : groq?.action === 'update-key' ? (
      <Button variant={fixVariant} onClick={() => openSection('key')}>
        {t('uiUpdateKey')}
      </Button>
    ) : groq?.action === 'review' ? (
      <Button variant={fixVariant} onClick={openSetup}>
        {t('popupReviewSetup')}
      </Button>
    ) : null;

  return (
    <Page title={t('extName')} size="narrow">
      <div className="clavis-popup">
        <section className="clavis-popup__actions" aria-label={t('popupActionsLabel')}>
          {onPdfTab ? (
            <Button variant="primary" className={POPUP_BTN.pdf} onClick={openReader}>
              <PdfIcon />
              {t('popupOpenReader')}
            </Button>
          ) : (
            <>
              {fixAction}
              <Button
                variant={fixAction === null ? 'primary' : 'default'}
                className={POPUP_BTN.explain}
                disabled={inject === 'busy'}
                onClick={onExplainHere}
              >
                <ExplainIcon />
                {inject === 'busy' ? t('popupInjectBusy') : t('popupInjectButton')}
              </Button>
              <Button className={POPUP_BTN.pdf} onClick={openReader}>
                <PdfIcon />
                {t('popupOpenReader')}
              </Button>
            </>
          )}
          {onPdfTab ? fixAction : null}
          {onPdfTab ? null : <p className="clavis-popup__hint">{t('popupInjectHint')}</p>}
        </section>

        <LiveStatus
          message={
            inject === 'idle'
              ? null
              : t(inject === 'busy' ? 'popupInjectBusy' : INJECT_MESSAGE[inject])
          }
          tone={inject === 'busy' ? 'info' : 'warning'}
        />

        <dl className="clavis-facts" aria-label={t('popupStatusLabel')} data-testid="popup-status">
          <dt>{t('popupGroqLabel')}</dt>
          <dd data-testid="popup-groq">
            {aiState.status === 'loading' ? (
              t('popupGroqChecking')
            ) : groq === null ? (
              t('popupGroqUnknown')
            ) : (
              <span className={`clavis-badge clavis-badge--${groq.tone}`}>{t(groq.text)}</span>
            )}
          </dd>
          <dt>{t('popupSiteLabel')}</dt>
          <dd data-testid="popup-site">
            {status === 'unknown'
              ? t('popupSiteChecking')
              : status === 'granted'
                ? t('popupSiteOn')
                : t('popupSiteOff')}
          </dd>
        </dl>

        {aiState.status === 'error' ? (
          <ErrorNotice error={aiState.error} onRetry={ai.reload} onOpenSettings={openSettings} />
        ) : null}

        {groq !== null && groq.notice.length > 0 ? (
          <Notice tone={groq.tone === 'danger' ? 'danger' : 'warning'}>
            {groq.notice.map((key) => (
              <p key={key}>{t(key)}</p>
            ))}
          </Notice>
        ) : null}

        {onPdfTab ? (
          <Notice testId="popup-pdf-help">
            <h2 className="clavis-notice__title">{t('popupPdfTitle')}</h2>
            <p>{t('popupPdfBody')}</p>
            <Button
              variant="link"
              className="clavis-inline-link"
              onClick={() => openSection('pdfHelp')}
            >
              {t('popupPdfHelp')}
            </Button>
          </Notice>
        ) : null}

        {status === 'not-granted' ? (
          <details className="clavis-disclosure" data-testid="popup-site-help">
            <summary>{t('siteHelpTitle')}</summary>
            <SiteAccessHelp bare />
            <div className="clavis-actions">
              <Button onClick={() => openSection('site')}>{t('siteHelpOpenSettings')}</Button>
            </div>
          </details>
        ) : null}

        {FEATURES.accountSync ? <AccountRow /> : null}

        <div className="clavis-actions" data-testid="popup-library">
          <Button className={POPUP_BTN.words} onClick={() => openLibrary()}>
            <BookmarkIcon />
            {t('popupSavedWords')}
          </Button>
          <Button className={POPUP_BTN.library} onClick={() => openLibrary('documents')}>
            <LibraryIcon />
            {t('popupLibrary')}
          </Button>
        </div>

        <footer className="clavis-popup__footer">
          <Button variant="link" className="clavis-inline-link" onClick={openSettings}>
            {t('popupSettings')}
          </Button>
        </footer>
      </div>
    </Page>
  );
}
