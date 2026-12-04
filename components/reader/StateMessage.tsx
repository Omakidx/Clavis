import type { ReactNode } from 'react';
import { SETTINGS_SECTION_ANCHORS } from '../../lib/config/constants';
import { t } from '../../lib/i18n';
import { MAX_PDF_BYTES, MAX_PDF_PAGES } from '../../lib/pdf/limits';
import type { ReaderErrorCode, ReaderState } from '../../lib/pdf/state';

function errorText(code: ReaderErrorCode, limit: 'bytes' | 'pages' | undefined): string {
  switch (code) {
    case 'CORRUPT':
      return t('readerErrorCorrupt');
    case 'PERMISSION':
      return t('readerErrorPermission');
    case 'TOO_LARGE':
      if (limit === 'pages') return t('readerErrorTooManyPages', String(MAX_PDF_PAGES));
      return t('readerErrorTooLarge', String(Math.round(MAX_PDF_BYTES / (1024 * 1024))));
    case 'UNSUPPORTED':
      return t('readerErrorUnsupported');
    case 'RENDER':
      return t('readerErrorRender');
  }
}

/** Hugeicons stroke-rounded artwork (24-unit grid), inlined: this chunk must stay free of the shared UI module. */
function Icon({
  size,
  className,
  children,
}: {
  size: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const PDF_ICON = (
  <>
    <path d="M20 13v-2.343c0-.818 0-1.226-.152-1.594-.153-.367-.442-.656-1.02-1.234L14.092 3.092c-.499-.499-.748-.748-1.057-.896a2 2 0 0 0-.198-.082C12.514 2 12.161 2 11.456 2c-3.245 0-4.868 0-5.967.886a3.4 3.4 0 0 0-.603.603C4 4.588 4 6.211 4 9.456V13M13 2.5V3c0 2.828 0 4.243.879 5.121C14.757 9 16.172 9 19 9h.5" />
    <path d="M19.75 16h-2.5a1 1 0 0 0-1 1v5m0-3h3M4.25 22v-6H6a1.75 1.75 0 0 1 0 3.5H4.25M10.25 16h1.5a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-1.5v-6Z" />
  </>
);

const FOLDER_ICON = (
  <>
    <path d="M2.5 20V8.877c0-1.288 0-1.931.285-2.407a2 2 0 0 1 .685-.685C3.946 5.5 4.594 5.5 5.892 5.5c.631 0 .947 0 1.234.088a2 2 0 0 1 .539.259c.248.169.444.414.835.903s.587.734.835.903a2 2 0 0 0 .539.259c.287.088.6.088 1.227.088H15c1.405 0 2.107 0 2.611.337a2 2 0 0 1 .552.552c.337.504.337 1.206.337 2.611" />
    <path d="m3.634 16.014.786-2c.479-1.218.719-1.827 1.218-2.17.5-.344 1.144-.344 2.434-.344h8.003c2.741 0 4.112 0 4.693.914.581.914.019 2.185-1.106 4.727l-.885 2c-.507 1.145-.76 1.718-1.247 2.038-.488.321-1.105.321-2.34.321H7.285c-2.632 0-3.948 0-4.533-.879-.585-.878-.096-2.121.882-4.607Z" />
    <path d="M11.5 4.515c.915-1.231 2.166-1.959 4.013-2.013a4.16 4.16 0 0 1 1.755.353C18.575 3.426 19.418 4.156 20 5.5L21.5 3" />
  </>
);

const KEYBOARD_ICON = (
  <g transform="translate(1.25 1.25)">
    <path d="M8.25 5.75h5c3.288 0 4.931 0 6.038.908.202.166.388.352.554.554.908 1.106.908 2.75.908 6.038s0 4.931-.908 6.038a4 4 0 0 1-.554.554c-1.107.908-2.75.908-6.038.908h-5c-3.288 0-4.931 0-6.038-.908a4 4 0 0 1-.554-.554C.75 18.181.75 16.538.75 13.25s0-4.931.908-6.038a4 4 0 0 1 .554-.554C3.319 5.75 4.963 5.75 8.25 5.75Z" />
    <path d="M10.75 5.75v-2a1 1 0 0 1 1-1 1 1 0 0 0 1-1v-1M5.75 10.75h1M10.25 10.75h1M14.75 10.75h1M5.75 15.75h10" />
  </g>
);

const HELP_ICON = (
  <g transform="translate(1.25 1.25)">
    <circle cx="10.75" cy="10.75" r="10" />
    <path d="M8.25 8.25a2.5 2.5 0 1 1 3.912 2.064c-.684.468-1.412 1.108-1.412 1.936" />
    <path d="M10.75 15.75h.009" strokeWidth="1.8" />
  </g>
);

interface StateMessageProps {
  state: ReaderState;
  /** A file is being dragged over the page. */
  dragging: boolean;
  /** Opens the file picker (the empty state's and the error states' action). */
  onOpen?: () => void;
  /** Shown under the open button in the empty state (the "Continue reading" list). */
  extra?: ReactNode;
}

/**
 * Message for the non-document states. `ready` and `password-required` render nothing here.
 * Every message is Clavis's own localized text chosen by state/code: nothing from the PDF (its
 * file name is the only exception and is rendered as a text node by React) reaches markup.
 */
export function StateMessage({ state, dragging, onOpen, extra }: StateMessageProps) {
  switch (state.phase) {
    case 'empty':
      return (
        <section className="reader-empty" data-testid="state-empty" data-dragging={dragging}>
          <div className="reader-empty__hero">
            <Icon className="reader-empty__icon" size={40}>
              {PDF_ICON}
            </Icon>
            <h2 className="reader-empty__title">{t('readerEmptyTitle')}</h2>
            <p className="reader-empty__body">{t('readerEmptyBody')}</p>
            {onOpen ? (
              <button
                type="button"
                className="clavis-button clavis-button--primary reader-empty__choose"
                onClick={onOpen}
              >
                <Icon size={18}>{FOLDER_ICON}</Icon>
                {t('readerEmptyChoose')}
              </button>
            ) : null}
            <p className="reader-empty__drop">
              {dragging ? t('readerDropActive') : t('readerEmptyHint')}
            </p>
          </div>
          {extra}
          <div className="reader-empty__footer">
            <p className="clavis-muted reader-empty__note">
              <Icon size={16}>{KEYBOARD_ICON}</Icon>
              <span>{t('readerShortcutsHint')}</span>
            </p>
            <p className="clavis-muted reader-empty__note">
              <Icon size={16}>{HELP_ICON}</Icon>
              <span>
                {t('readerEmptyChrome')}{' '}
                {/* A plain link: the reader's first-load chunks must not pull in the shared UI module. */}
                <a
                  href={`/options.html#${SETTINGS_SECTION_ANCHORS.pdfHelp}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t('readerEmptyHelp')}
                  <span className="clavis-sr-only"> {t('uiOpensInNewTab')}</span>
                </a>
              </span>
            </p>
          </div>
        </section>
      );
    case 'loading':
      return (
        <div className="reader-message" role="status" data-testid="state-loading">
          <p>{t('readerLoading', state.name)}</p>
          {state.progress === undefined ? null : (
            <progress
              className="reader-progress"
              max={100}
              value={Math.round(state.progress * 100)}
              aria-label={t('readerLoading', state.name)}
              data-testid="state-progress"
            />
          )}
        </div>
      );
    case 'error':
      return (
        <div
          className="reader-message reader-message--error"
          role="alert"
          data-testid="state-error"
          data-code={state.code}
        >
          <p>{errorText(state.code, state.limit)}</p>
          {onOpen ? (
            <div className="clavis-actions reader-empty__actions">
              <button type="button" className="clavis-button" onClick={onOpen}>
                {t('readerChooseAnother')}
              </button>
            </div>
          ) : null}
        </div>
      );
    case 'image-only':
      return (
        <p className="reader-banner" role="status" data-testid="state-image-only">
          {t('readerImageOnly')}
        </p>
      );
    default:
      return null;
  }
}
