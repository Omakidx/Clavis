import type { SelectionKind } from '../../lib/contracts/selection';
import { LIMITS } from '../../lib/config/constants';
import { t } from '../../lib/i18n';
import type { ToolbarActionName } from '../../lib/selection/ui-api';
import { toolbarIcon } from './icons';

/** What the toolbar shows. */
export type ToolbarMode =
  /** Lookup and Speak for a selection within the limit. */
  | 'actions'
  /** "Selection too long" with the single trim action. */
  | 'too-long'
  /** A message that is not about a selection, with a close button. */
  | 'notice';

/** Buttons the user can press, in focus order. */
export type ButtonName =
  | Exclude<ToolbarActionName, 'dismiss'>
  | 'close'
  /** The compact speed toggle next to Speak. */
  | 'slow'
  /** Look up and save (a word or phrase): the card saves it once its answer has loaded. */
  | 'save'
  /** "Voice settings" in the no-voice message. */
  | 'voice-settings';

/** Where Listen is (set from what the action REPORTS, never guessed). */
export type ListenViewStatus = 'idle' | 'starting' | 'playing' | 'ended' | 'failed' | 'unavailable';

export interface ListenViewState {
  status: ListenViewStatus;
  /** The Slow toggle is on (the user's choice, else the speed the last playback used). */
  slow: boolean;
  /** Plain text under the toolbar: why nothing plays, or that playback broke off. */
  message: string;
  /** What to do about it (for example installing a voice). */
  hint: string;
  /** One-time privacy note: the voice sends the text to an online service. */
  note: string;
}

/** Where the Save button is: idle, saved (filled bookmark, from the moment it is pressed) or a short error. */
export interface SaveViewState {
  status: 'idle' | 'saved' | 'error';
}

export interface ToolbarViewProps {
  mode: ToolbarMode;
  kind: SelectionKind;
  /** The notice text (mode `notice`). */
  notice: string;
  /**
   * Set after Explain: the card with the captured text. `note` is the state line.
   * `slot` replaces both with an empty container the separately loaded explanation card draws in
   * (CardSurface in lib/selection/ui-api.ts); the toolbar never renders model text itself.
   */
  card: { action: 'explain'; text: string; note: string; slot?: boolean } | null;
  /** Set after the trim action: the exact text that would be used, and its length. */
  trimmed: { text: string; length: number } | null;
  /** Explain is working (aria-disabled, highlighted) until its action settles. */
  busy: 'explain' | null;
  listen: ListenViewState;
  /** Offer Save: a word or phrase the library can keep, in a host that can explain. */
  savable?: boolean;
  save?: SaveViewState;
  /** Text for the polite live region; empty when there is nothing to announce. */
  live: string;
  /** `event` is the click that triggered it; the shell ignores untrusted (page-made) ones. */
  onAction(action: ButtonName, event: Event): void;
}

/**
 * Element factory with the signature shared by `React.createElement` and Preact's `h`, so the
 * view is written once and stays independent of the UI library.
 */
export type CreateElement<N> = (
  type: string,
  props: Record<string, unknown> | null,
  ...children: Array<N | string | null>
) => N;

const SAVE_LABEL = {
  idle: 'toolbarSave',
  saved: 'cardSaved',
  error: 'toolbarSaveFailed',
} as const;

const COUNT = LIMITS.maxSelectionChars.toLocaleString();

export function toolbarView<N>(props: ToolbarViewProps, h: CreateElement<N>): N {
  const { mode, card, trimmed } = props;

  const button = (name: ButtonName, label: string, icon?: 'lookup' | 'speak' | 'save'): N =>
    h(
      'button',
      {
        type: 'button',
        className: icon ? `button button--${icon}` : 'button',
        'data-action': name,
        'aria-disabled': props.busy === name ? 'true' : null,
        'data-state': props.busy === name ? 'working' : null,
        onClick: (event: Event) => props.onAction(name, event),
      },
      icon ? toolbarIcon(icon, h) : null,
      label,
    );

  const { listen } = props;
  const listenButton = (): N =>
    h(
      'button',
      {
        type: 'button',
        className: 'button button--speak',
        'data-action': 'listen',
        'aria-busy': listen.status === 'starting' ? 'true' : null,
        'data-state':
          listen.status === 'starting' ? 'working' : listen.status === 'playing' ? 'playing' : null,
        onClick: (event: Event) => props.onAction('listen', event),
      },
      toolbarIcon('speak', h),
      listen.status === 'starting'
        ? h('span', { className: 'spinner', 'aria-hidden': 'true' })
        : null,
      listen.status === 'playing'
        ? t('speechStop')
        : listen.status === 'starting'
          ? t('speechCancel')
          : listen.status === 'ended'
            ? t('speechReplay')
            : t('toolbarListen'),
    );

  const slowButton = (): N =>
    h(
      'button',
      {
        type: 'button',
        className: 'button button--speed',
        'data-action': 'slow',
        'aria-pressed': listen.slow ? 'true' : 'false',
        'aria-label': t('speechSpeedToggle'),
        title: t('speechSpeedToggle'),
        onClick: (event: Event) => props.onAction('slow', event),
      },
      t('speechSlow'),
    );

  const listenCard =
    listen.message === '' && listen.note === ''
      ? null
      : h(
          'div',
          { className: 'card', 'data-clavis': 'listen-status', 'data-status': listen.status },
          listen.message === ''
            ? null
            : h('p', { 'data-clavis': 'listen-message' }, listen.message),
          listen.hint === ''
            ? null
            : h('p', { className: 'card__note', 'data-clavis': 'listen-hint' }, listen.hint),
          listen.note === ''
            ? null
            : h('p', { className: 'card__note', 'data-clavis': 'listen-note' }, listen.note),
          listen.status === 'unavailable'
            ? button('voice-settings', t('speechVoiceSettings'))
            : null,
        );

  const saveButton = (): N => {
    const status = props.save?.status ?? 'idle';
    const label = t(SAVE_LABEL[status]);
    return h(
      'button',
      {
        type: 'button',
        className: 'button button--save',
        'data-action': 'save',
        // The visible "Save" is short; the accessible name says what it saves.
        'aria-label': status === 'idle' ? t('cardSave') : label,
        'aria-pressed': status === 'saved' ? 'true' : 'false',
        'data-state': status === 'error' ? 'error' : null,
        title: t('toolbarSaveHint'),
        onClick: (event: Event) => props.onAction('save', event),
      },
      toolbarIcon('save', h),
      label,
    );
  };

  const toolbar = (...buttons: Array<N | null>): N =>
    h(
      'div',
      {
        className: 'toolbar',
        role: 'toolbar',
        'aria-label': t('toolbarGroupLabel'),
        'data-clavis': 'toolbar',
      },
      ...buttons,
    );

  const head =
    mode === 'too-long'
      ? h(
          'div',
          { className: 'card', 'data-clavis': 'limit' },
          h('p', { className: 'card__title' }, t('toolbarTooLong')),
          h('p', { className: 'card__note' }, t('toolbarTooLongHint', COUNT)),
        )
      : mode === 'notice'
        ? h(
            'div',
            { className: 'card', 'data-clavis': 'notice' },
            h('p', null, props.notice),
            button('close', t('toolbarClose')),
          )
        : null;

  return h(
    'div',
    {
      className: 'panel',
      'data-clavis': 'panel',
      'data-kind': props.kind,
      'data-mode': mode,
      'data-card': card?.slot === true ? 'explain' : null,
    },
    head,
    mode === 'actions'
      ? toolbar(
          button('explain', t('toolbarExplain'), 'lookup'),
          props.savable ? saveButton() : null,
          listenButton(),
          slowButton(),
        )
      : mode === 'too-long'
        ? toolbar(button('trim', t('toolbarUseFirst', COUNT)))
        : null,
    mode === 'actions' ? listenCard : null,
    trimmed === null
      ? null
      : h(
          'div',
          { className: 'card', 'data-clavis': 'trimmed' },
          h('p', { className: 'card__note' }, t('toolbarTrimmed', trimmed.length.toLocaleString())),
          h(
            'p',
            {
              className: 'card__text card__text--scroll',
              tabIndex: 0,
              dir: 'auto',
              role: 'group',
              'aria-label': t('toolbarTrimmedPreview'),
              'data-clavis': 'trimmed-text',
            },
            trimmed.text,
          ),
        ),
    card === null
      ? null
      : card.slot === true
        ? // A different tag than the state-line card, so switching between them never reuses a node
          // that holds the loaded card's own tree.
          h('section', { className: 'card-slot', 'data-clavis': 'card-slot' })
        : h(
            'div',
            { className: 'card', 'data-clavis': 'card', 'data-action': card.action },
            h('p', { className: 'card__note', 'data-clavis': 'card-note' }, card.note),
            h('p', { className: 'card__text', dir: 'auto', 'data-clavis': 'card-text' }, card.text),
          ),
    h('div', { className: 'sr-only', role: 'status', 'data-clavis': 'live' }, props.live),
  );
}
