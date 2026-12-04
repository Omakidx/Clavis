/**
 * Single source of truth for Clavis configuration constants.
 *
 * Everything here is non-secret and extension-ID independent. Nothing in this
 * file may ever hold an API key or a user-specific value.
 * See docs/architecture.md §3, §4, §6 and docs/requirements.md §4.2-§4.3.
 */

/** Wire-format version carried by every cross-context message (`v`). */
export const MESSAGE_VERSION = 1 as const;

/** Groq provider endpoints (architecture §6). Reached only over https. */
export const GROQ = {
  apiBase: 'https://api.groq.com/openai/v1',
  chatCompletionsUrl: 'https://api.groq.com/openai/v1/chat/completions',
  modelsUrl: 'https://api.groq.com/openai/v1/models',
  /** Narrow host permission pattern; never request `<all_urls>` for Groq. */
  hostPermission: 'https://api.groq.com/*',
} as const;

/**
 * Model CANDIDATES, not shipped defaults (decision D-09).
 *
 * The final quick/deep defaults are set from Spike A measurements (quality and
 * p95 latency on the regression fixtures, plus at least one non-reasoning
 * model). Both are reasoning models, so `reasoning_effort` and the
 * `max_completion_tokens` budget must be tuned before these become defaults.
 * They must also be verified against the user's actual model list; never
 * silently upgrade to a billable tier.
 */
export const MODEL_CANDIDATES = {
  quick: 'openai/gpt-oss-20b',
  deep: 'openai/gpt-oss-120b',
} as const;

/** Default for an unset model preference; explicit user selections always take priority. */
export const RECOMMENDED_MODEL = 'openai/gpt-oss-20b';

/** Input ceilings (requirements §4.2, normative). Engineering defaults, not Groq maxima. */
export const LIMITS = {
  /** Maximum selected/spoken text, in UTF-16 code units, after trimming. */
  maxSelectionChars: 2000,
  /** Maximum combined `contextBefore` + `contextAfter` length. */
  maxContextChars: 1000,
  /**
   * Upper bound on the serialized size of one inbound message. The largest
   * legitimate message is ~3,000 chars of text (up to 4 UTF-8 bytes each) plus
   * JSON overhead, so 32 KiB leaves headroom while stopping memory abuse.
   */
  maxMessageBytes: 32 * 1024,
  /**
   * Upper bound on the serialized size of the side-panel hand-off (FR-042): the selection snapshot
   * plus every loaded explanation. The result schemas bound each field (the largest, Translate and
   * Simplify, are 4,000 characters each); six results at 3 UTF-8 bytes a character stay below this.
   */
  maxHandoffBytes: 128 * 1024,
  /** Bounded length of a BCP-47-ish language tag. */
  maxLanguageTagChars: 35,
  /** Bounded length of a model identifier. */
  maxModelIdChars: 128,
  /** Bounded length of a user-visible error message. */
  maxErrorMessageChars: 500,
  /** Bounded length of an API key accepted by the privileged routes. */
  maxApiKeyChars: 512,
} as const;

/** Text-to-speech rates (requirements §4.3). */
export const TTS_RATES = {
  normal: 1.0,
  slow: 0.75,
  min: 0.5,
  max: 2.0,
} as const;

/**
 * Optional host permissions requested at runtime from a user gesture so the
 * content observer can run on websites (architecture §3).
 */
export const OPTIONAL_SITE_ORIGINS = ['http://*/*', 'https://*/*'] as const;

/** Registered content script id for the dynamically registered observer. */
export const CONTENT_SCRIPT_ID = 'clavis-observer' as const;

/** Extension page routes. Root-relative so they are independent of the extension ID. */
export const EXTENSION_PAGES = {
  popup: '/popup.html',
  onboarding: '/onboarding.html',
  options: '/options.html',
  reader: '/reader.html',
  /** The side panel (FR-042). One panel per tab: the tab id is a query parameter of its path. */
  sidepanel: '/sidepanel.html',
  /** Saved words, per-word chat and the documents read in the reader (Clavis Sync, P1). */
  library: '/library.html',
} as const;

/** Network timeouts in milliseconds. Every external call must be bounded. */
export const REQUEST_TIMEOUT_MS = {
  /** Default for an explain request. */
  default: 30_000,
  /** Key verification via the models endpoint. */
  keyValidation: 10_000,
} as const;

/**
 * Per-sender limits on AI requests (Phase 2 security review, HIGH-1 follow-up).
 * A "sender" is one tab, or one tab-less extension page. The token bucket holds at most
 * `capacity` requests and refills evenly over `windowMs`, so the sustained rate is
 * capacity / windowMs (20 per minute, D-21: core + up to three lazy tabs per selection). At most
 * one AI_EXPLAIN is in flight per sender.
 */
export const AI_RATE_LIMIT = {
  capacity: 20,
  windowMs: 60_000,
  /** Upper bound on tracked senders, so a flood of tab ids cannot grow memory without bound. */
  maxTrackedSenders: 256,
} as const;

/**
 * Feature flags for Should-priority features (requirements §2), switched on only after their
 * prompt regression fixtures pass on the default model (D-25: Translate on, Grammar off). The card
 * hides flagged tabs and the background rejects flagged modes with INVALID_REQUEST.
 */
export const FEATURES = {
  grammarTab: false,
  translateTab: true,
  /**
   * Optional Google account and sync (docs/clavis-sync-design.md). On since 1.1.0. Set it
   * false to hide all account UI and stop every request to the Clavis API. The local features
   * (saved words, library, reading progress) do not depend on it.
   */
  accountSync: true,
} as const;

/**
 * Clavis Sync endpoints (docs/clavis-sync-design.md 7.1). The store build contains exactly these
 * two hosts. Overrides (a local API and a fake Google on localhost) exist only where
 * `ENDPOINT_OVERRIDES` is true (CLAVIS_FORCE_FEATURES test builds, which audit-zip refuses to
 * package) or in a `wxt` dev-server build (`import.meta.env.DEV`, read in lib/account/config.ts). In every other build the override env vars are ignored.
 */
export const CLAVIS_API_ORIGIN_DEFAULT = 'https://clavis-api-production.up.railway.app';
/**
 * The public Web-application OAuth client id of Clavis Sync (design 2.1): not a secret, the same
 * in every shipped copy. A build may override it with `WXT_CLAVIS_GOOGLE_CLIENT_ID`; the client
 * SECRET exists only on the server.
 */
export const GOOGLE_CLIENT_ID_DEFAULT =
  '369303980188-9gn5c8jk0ojia68hi3m3gn7arqqpspqc.apps.googleusercontent.com';
export const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const ENDPOINT_OVERRIDES: boolean = false;

/** Sync engine timing (design 4.7). */
export const SYNC = {
  /** Push waits this long after the first SYNC_KICK so edits (reading progress) coalesce. */
  pushDebounceMs: 5_000,
  /** Periodic pull while signed in. */
  alarmPeriodMinutes: 30,
  /** Backoff after a failed run: 1, 2, 4 ... 60 minutes. */
  backoffBaseMs: 60_000,
  backoffMaxMs: 3_600_000,
  /** Final push at sign-out may take this long. */
  signOutPushBudgetMs: 10_000,
  /** A page-open pull (SYNC_KICK {pull}) is skipped if the last pull was this recent. */
  pullKickMinGapMs: 15_000,
  alarmName: 'clavis-sync',
  retryAlarmName: 'clavis-sync-retry',
  lockName: 'clavis-sync',
} as const;

/** Feature flag per explain mode that is not part of the Must set (see `FEATURES`). */
export const MODE_FEATURE_FLAGS = {
  grammar: 'grammarTab',
  translate: 'translateTab',
} as const satisfies Record<string, keyof typeof FEATURES>;

/**
 * Build output of the explanation card script (D-08: loaded on the first Explain, never with the
 * observer). Manifest-relative path handed to `scripting.executeScript` by LOAD_EXPLAIN_CARD;
 * the one place to change if the card entrypoint moves. WXT places a content-script entrypoint
 * named `explain-card` at this path.
 */
export const EXPLAIN_CARD_SCRIPT_FILE = 'explain-card.js';
/** Toolbar UI, injected only for the first selection in a website document. */
export const TOOLBAR_SCRIPT_FILE = 'toolbar.js';

/** Settings page sections OPEN_SETTINGS can jump to (anchor ids in the options page). */
export const SETTINGS_SECTION_ANCHORS = {
  key: 'section-key',
  model: 'section-model',
  privacy: 'section-privacy',
  voice: 'section-voice',
  /** Website access (the popup and onboarding send people here to turn automatic mode on). */
  site: 'section-site-access',
  /** The PDF help inside Settings > Help (the popup and the reader's empty state link to it). */
  pdfHelp: 'section-help-pdf',
} as const;
