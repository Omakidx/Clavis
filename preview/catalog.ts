/**
 * Every surface and state the preview can show, as links. `params` are query parameters of the
 * screen (see preview/env.ts); the index adds the scenario chosen at the top (signed in/out...) to
 * each link unless the entry sets that parameter itself. `expect` is text the page must contain
 * once it has loaded and its `do` steps have run (the preview's own smoke check).
 */
export interface Entry {
  title: string;
  screen: string;
  params?: Record<string, string>;
  hash?: string;
  note?: string;
  expect?: string;
  /** The dev server of the web dashboard, not a preview screen. */
  external?: string;
}
export interface Group {
  id: string;
  title: string;
  blurb?: string;
  entries: Entry[];
}

const e = (
  title: string,
  screen: string,
  params: Record<string, string> = {},
  extra: Partial<Entry> = {},
): Entry => ({
  title,
  screen,
  params,
  ...extra,
});
/** `do` steps, joined. */
const steps = (...list: string[]): string => list.join('~');
const KEY = 'gsk_PreviewKey0000000000000000000000000000000000abcd';

export const GROUPS: Group[] = [
  {
    id: 'settings',
    title: 'Settings (options page)',
    blurb:
      'One page with five groups. Each link opens a group; the rest open a dialog or a state inside it.',
    entries: [
      e(
        'Connection: Groq key (connected)',
        'options',
        {},
        { hash: 'section-key', expect: 'Ending in abcd' },
      ),
      e(
        'Connection: no key',
        'options',
        { key: 'none' },
        { hash: 'section-key', expect: 'No Groq key is connected' },
      ),
      e(
        'Connection: key rejected after a check',
        'options',
        { key: 'invalid', do: steps('click:Test connection') },
        {
          hash: 'section-key',
          expect: 'Not accepted by Groq',
          note: 'Test connection against a key Groq now refuses.',
        },
      ),
      e(
        'Connection: Groq refuses with 403 (diagnostics)',
        'options',
        { ai: 'forbidden', do: steps('click:Test connection') },
        {
          hash: 'section-key',
          expect: '403',
          note: 'The detailed 403 explanation and Copy diagnostics.',
        },
      ),
      e(
        'Key dialog: Change key form',
        'options',
        { do: steps('click:Change key') },
        { hash: 'section-key', expect: 'Your Groq key' },
      ),
      e(
        'Key dialog: Remove key confirmation',
        'options',
        { do: steps('click:Remove key') },
        { hash: 'section-key', expect: 'Remove your Groq key?' },
      ),
      e(
        'Key form: empty / wrong format',
        'options',
        { key: 'none', do: steps('type:Your Groq key=two words', 'click:Connect') },
        { hash: 'section-key', expect: "doesn't look like a key" },
      ),
      e(
        'Key form: connected after Connect',
        'options',
        { key: 'none', do: steps(`type:Your Groq key=${KEY}`, 'click:Connect') },
        { hash: 'section-key', expect: 'Groq accepted your key' },
      ),
      e(
        'Key form: Groq rejects the key',
        'options',
        { key: 'none', ai: 'badkey', do: steps(`type:Your Groq key=${KEY}`, 'click:Connect') },
        { hash: 'section-key', expect: "didn't accept" },
      ),
      e(
        'Key form: only for this session',
        'options',
        { key: 'none', do: steps('click:Only for this session') },
        { hash: 'section-key', expect: 'Only for this session' },
      ),
      e(
        'Connection: Model',
        'options',
        {},
        { hash: 'section-model', expect: 'Model used for Explain' },
      ),
      e('Preferences', 'options', {}, { hash: 'section-preferences', expect: 'Preferences' }),
      e('Voice', 'options', {}, { hash: 'section-voice', expect: 'Voice' }),
      e(
        'Voice: no voices installed',
        'options',
        { voices: 'none' },
        { hash: 'section-voice', expect: 'No voices found' },
      ),
      e(
        'Website access: on',
        'options',
        { site: 'on' },
        { hash: 'section-site-access', expect: 'Website access is on' },
      ),
      e(
        'Website access: off',
        'options',
        { site: 'off' },
        { hash: 'section-site-access', expect: 'Website access is off' },
      ),
      e(
        'Website access: remove access',
        'options',
        { site: 'on', do: steps('click:Remove website access') },
        { hash: 'section-site-access', expect: 'Website access was removed' },
      ),
      e(
        'Website access: add a disabled site',
        'options',
        { do: steps('type:Website address=news.example.com', 'click:Add website') },
        { hash: 'section-site-access', expect: 'Added news.example.com' },
      ),
      e(
        'Website access: invalid site address',
        'options',
        { do: steps('type:Website address=not a site', 'click:Add website') },
        { hash: 'section-site-access', expect: "doesn't look like a website address" },
      ),
      e(
        'Account: signed in',
        'options',
        { account: 'in' },
        { hash: 'section-account', expect: 'Signed in as awwalm513@gmail.com' },
      ),
      e(
        'Account: signed out',
        'options',
        { account: 'out' },
        { hash: 'section-account', expect: 'Sign in with Google' },
      ),
      e(
        'Account: signed out because the session ended',
        'options',
        { account: 'out', notice: 'session-ended' },
        { hash: 'section-account', expect: 'account session ended' },
      ),
      e(
        'Account: signing in (waiting for Google)',
        'options',
        { account: 'out', signin: 'slow', do: steps('click:Sign in with Google') },
        { hash: 'section-account', expect: 'Waiting for Google' },
      ),
      e(
        'Account: sign-in cancelled',
        'options',
        { account: 'out', signin: 'cancel', do: steps('click:Sign in with Google') },
        { hash: 'section-account', expect: 'Sign in with Google' },
      ),
      e(
        'Account: sign-in failed',
        'options',
        { account: 'out', signin: 'fail', do: steps('click:Sign in with Google') },
        { hash: 'section-account', expect: 'ign' },
      ),
      e(
        'Account: email not verified',
        'options',
        { account: 'out', signin: 'unverified', do: steps('click:Sign in with Google') },
        { hash: 'section-account', expect: 'verified' },
      ),
      e(
        'Account: cannot reach the service',
        'options',
        { account: 'out', api: 'offline', do: steps('click:Sign in with Google') },
        { hash: 'section-account', expect: 'reach the sync service' },
      ),
      e(
        'Account: sync failed (offline)',
        'options',
        { account: 'in', api: 'offline', do: steps('click:Sync now') },
        { hash: 'section-account', expect: 'Signed in as' },
      ),
      e(
        'Account dialog: Sign out',
        'options',
        { account: 'in', do: steps('click:Sign out') },
        { hash: 'section-account', expect: 'Sign out of Clavis?' },
      ),
      e(
        'Account dialog: Sign out, keep a copy unticked',
        'options',
        { account: 'in', do: steps('click:Sign out', 'click:Keep a copy on this device') },
        { hash: 'section-account', expect: 'Keep a copy on this device' },
      ),
      e(
        'Account dialog: Sign out everywhere',
        'options',
        { account: 'in', do: steps('click:Sign out everywhere') },
        { hash: 'section-account', expect: 'Sign out everywhere?' },
      ),
      e(
        'Account: after signing out',
        'options',
        { account: 'in', do: steps('click:Sign out', 'wait:600', 'click:Sign out@2') },
        { hash: 'section-account', expect: 'Sign in with Google' },
      ),
      e('Privacy and data', 'options', {}, { hash: 'section-privacy', expect: 'Privacy and data' }),
      e(
        'Privacy: Clear all data confirmation',
        'options',
        { do: steps('click:Clear all data') },
        { hash: 'section-privacy', expect: 'Clear all Clavis data?' },
      ),
      e(
        'Privacy: data cleared',
        'options',
        { do: steps('click:Clear all data', 'wait:700', 'click:Clear all data') },
        { hash: 'section-privacy', expect: 'All Clavis data was removed' },
      ),
      e('Help', 'options', {}, { hash: 'section-help', expect: 'Help' }),
      e('Help: PDF help', 'options', {}, { hash: 'section-help-pdf' }),
    ],
  },
  {
    id: 'onboarding',
    title: 'Onboarding (first run)',
    blurb:
      'The seven steps one by one. "New" setup means nothing is accepted yet, as on a fresh install.',
    entries: [
      e('1 Welcome', 'onboarding', { setup: 'new' }, { expect: 'Welcome to Clavis' }),
      e(
        '2 Your data (disclosure)',
        'onboarding',
        { setup: 'new', step: 'disclosure' },
        { expect: 'I understand' },
      ),
      e(
        '2b Your data, accepted',
        'onboarding',
        { setup: 'new', step: 'disclosure', do: steps('click:I understand') },
        { expect: 'Next' },
      ),
      e(
        '3 Website access',
        'onboarding',
        { setup: 'new', step: 'access', site: 'off' },
        { expect: 'Enable on websites' },
      ),
      e(
        '3b Website access, granted',
        'onboarding',
        { setup: 'new', step: 'access', site: 'off', do: steps('click:Enable on websites') },
        { expect: 'Next' },
      ),
      e(
        '3c Website access, declined ("Not now")',
        'onboarding',
        { setup: 'new', step: 'access', site: 'off', do: steps('click:Not now') },
        { expect: 'Next' },
      ),
      e(
        '3d Website access: waiting for the Chrome prompt',
        'onboarding',
        {
          setup: 'new',
          step: 'access',
          site: 'off',
          perm: 'pending',
          do: steps('click:Enable on websites'),
        },
        { expect: 'Waiting for your answer' },
      ),
      e(
        '3e Website access: refused in Chrome',
        'onboarding',
        {
          setup: 'new',
          step: 'access',
          site: 'off',
          perm: 'denied',
          do: steps('click:Enable on websites'),
        },
        { expect: 'stayed off' },
      ),
      e(
        '3f Website access: prompt failed',
        'onboarding',
        {
          setup: 'new',
          step: 'access',
          site: 'off',
          perm: 'error',
          do: steps('click:Enable on websites'),
        },
        { expect: 'could not show the permission prompt' },
      ),
      e(
        '4 Connect Groq (no key)',
        'onboarding',
        { setup: 'new', step: 'connect', key: 'none' },
        { expect: 'Your Groq key' },
      ),
      e(
        '4b Connect Groq (key connected)',
        'onboarding',
        { setup: 'new', step: 'connect', key: 'set' },
        { expect: 'Groq accepted' },
      ),
      e(
        '4c Connect Groq (rejected)',
        'onboarding',
        {
          setup: 'new',
          step: 'connect',
          key: 'none',
          ai: 'badkey',
          do: steps(`type:Your Groq key=${KEY}`, 'click:Connect'),
        },
        { expect: "didn't accept" },
      ),
      e(
        '5 Preferences',
        'onboarding',
        { setup: 'new', step: 'preferences' },
        { expect: 'Preferences' },
      ),
      e('6 Practice', 'onboarding', { setup: 'new', step: 'practice' }, { expect: 'practice' }),
      e(
        '7 Done (signed out)',
        'onboarding',
        { setup: 'new', step: 'done', account: 'out' },
        { expect: 'Done' },
      ),
      e(
        '7 Done (signed in)',
        'onboarding',
        { setup: 'new', step: 'done', account: 'in' },
        { expect: 'Done' },
      ),
    ],
  },
  {
    id: 'popup',
    title: 'Toolbar popup',
    blurb:
      'A 360px-wide panel in the real browser; here it fills the tab. Resize the pane to see it narrow.',
    entries: [
      e(
        'Everything ready (signed in, website access on)',
        'popup',
        { account: 'in' },
        { expect: 'Signed in as' },
      ),
      e('Signed out', 'popup', { account: 'out' }, { expect: 'Sign in to sync' }),
      e('No Groq key', 'popup', { key: 'none' }, { expect: 'Connect Groq' }),
      e(
        'Groq key rejected',
        'popup',
        { key: 'invalid' },
        {
          expect: 'Update key',
          note: 'Needs a re-check: use Test connection in Settings; the popup shows the saved status.',
        },
      ),
      e(
        'Website access off (help shown)',
        'popup',
        { site: 'off' },
        { expect: 'Using Clavis without website access' },
      ),
      e('The tab is a PDF', 'popup', { tab: 'pdf' }, { expect: 'Open PDF reader' }),
      e(
        'Explain on this page: nothing selected',
        'popup',
        { do: steps('click:Explain on this page') },
        { expect: 'Select' },
      ),
      e(
        'Explain on this page: restricted page',
        'popup',
        { tab: 'restricted', do: steps('click:Explain on this page') },
        { expect: "can't run", note: 'The tab is chrome://extensions.' },
      ),
      e(
        'Explain on this page: no access to the page',
        'popup',
        { site: 'off', inject: 'noaccess', do: steps('click:Explain on this page') },
        { expect: 'access' },
      ),
      e(
        'Explain on this page: failed',
        'popup',
        { inject: 'fail', do: steps('click:Explain on this page') },
        { expect: "couldn't run" },
      ),
      e(
        'Background not answering',
        'popup',
        { nobg: '1' },
        {
          expect: 'Clavis',
          note: 'Every request gets no reply: the "could not reach Clavis" states.',
        },
      ),
      e(
        'Sign in busy / failed',
        'popup',
        { account: 'out', signin: 'fail', do: steps('click:Sign in with Google') },
        { expect: 'Sign in' },
      ),
    ],
  },
  {
    id: 'library',
    title: 'Library',
    entries: [
      e('Saved words (15)', 'library', {}, { expect: '15 saved' }),
      e(
        'Saved words: date filter (Last 7 days)',
        'library',
        { do: steps('pick:Saved date=Last 7 days') },
        { expect: 'saved' },
      ),
      e(
        'Saved words: date + source (Today, PDFs)',
        'library',
        { do: steps('pick:Saved date=Today', 'click:PDFs') },
        { expect: '2 saved' },
      ),
      e(
        'Saved words: filters find nothing',
        'library',
        { do: steps('pick:Saved date=Today', 'click:Web pages') },
        { expect: 'match these filters' },
      ),
      e(
        'Saved words: Pronounce a word',
        'library',
        { do: steps('click:Pronounce ephemeral') },
        { expect: 'Pronounce ephemeral' },
      ),
      e(
        'Library header: signed out (sign-in link)',
        'library',
        { account: 'out' },
        {
          expect: 'Sign in to sync',
        },
      ),
      e(
        'Word detail with chat (short meaning)',
        'library',
        { do: steps('click:ephemeral') },
        { expect: 'Ask about this word' },
      ),
      e(
        'Word detail, long meaning and caveat',
        'library',
        { do: steps('click:meticulous') },
        { expect: 'Note' },
      ),
      e(
        'Word detail, PDF source',
        'library',
        { do: steps('click:amortization') },
        { expect: 'Quarterly Report 2026' },
      ),
      e(
        'Word chat: ask a question (live answer)',
        'library',
        {
          do: steps(
            'click:serendipity',
            'type:Your question=Use it in a sentence',
            'click:Ask',
            'wait:1500',
          ),
        },
        { expect: 'Answer received' },
      ),
      e(
        'Word chat: Groq error',
        'library',
        {
          ai: 'ratelimit',
          do: steps(
            'click:serendipity',
            'type:Your question=Use it in a sentence',
            'click:Ask',
            'wait:1500',
          ),
        },
        { expect: 'Ask about this word' },
      ),
      e(
        'Word chat: first-send confirmation',
        'library',
        {
          disclosure: 'pending',
          do: steps('click:serendipity', 'type:Your question=Use it in a sentence', 'click:Ask'),
        },
        { expect: 'Send to Groq' },
      ),
      e(
        'Word chat: no Groq key',
        'library',
        { key: 'none', do: steps('click:serendipity') },
        { expect: 'Ask about this word' },
      ),
      e(
        'Word dialog: Delete word',
        'library',
        { do: steps('click:ephemeral', 'click:Delete word') },
        { expect: 'This removes the saved word' },
      ),
      e(
        'Search: no match',
        'library',
        { do: steps('type:Search saved words=zzzz') },
        { expect: 'No saved word matches' },
      ),
      e('Saved words: empty', 'library', { library: 'empty' }, { expect: 'No saved words yet' }),
      e(
        'Documents (4, one stored in account)',
        'library',
        { account: 'in', do: steps('click:Documents') },
        { hash: 'documents', expect: 'Stored in account' },
      ),
      e(
        'Documents: covers (two real, two fallback)',
        'library',
        { account: 'out' },
        { hash: 'documents', expect: 'Quarterly Report 2026' },
      ),
      e(
        'Documents: signed out',
        'library',
        { account: 'out' },
        { hash: 'documents', expect: 'Page 2 of 3' },
      ),
      e(
        'Documents: empty',
        'library',
        { library: 'empty' },
        { hash: 'documents', expect: 'No documents yet' },
      ),
      e(
        'Document dialog: Remove from library',
        'library',
        { do: steps('click:Remove@1') },
        { hash: 'documents', expect: 'Remove "Attention and Memory"' },
      ),
      e(
        'Document dialog: Remove stored file',
        'library',
        { account: 'in', do: steps('click:Remove the stored file of') },
        { hash: 'documents', expect: 'Remove the stored file' },
      ),
      e('Library: loading', 'library', { idb: 'slow' }, { expect: 'Loading your library' }),
      e(
        'Library: cannot open local data',
        'library',
        { idb: 'fail' },
        { expect: "couldn't open the data" },
      ),
    ],
  },
  {
    id: 'reader',
    title: 'PDF reader',
    blurb:
      'Sample PDFs are generated in the page; the others are the repository test fixtures. The encrypted one opens with the password clavis-test.',
    entries: [
      e('Empty ("Open a PDF")', 'reader', {}, { expect: 'Open PDF' }),
      e('Empty, signed out', 'reader', { account: 'out' }, { expect: 'Open PDF' }),
      e(
        'PDF loaded: progress, highlights, resume note',
        'reader',
        { pdf: 'attention' },
        { expect: 'Continued where you stopped' },
      ),
      e(
        'PDF loaded: Save to account (signed in)',
        'reader',
        { account: 'in', pdf: 'attention' },
        { expect: 'Save to account' },
      ),
      e(
        'PDF loaded: Stored in account',
        'reader',
        { account: 'in', pdf: 'maps' },
        { expect: 'Stored in account' },
      ),
      e(
        'PDF loaded, signed out (no account button)',
        'reader',
        { pdf: 'attention', account: 'out' },
        { expect: 'attention-and-memory.pdf' },
      ),
      e(
        'Open from account (?doc=)',
        'reader',
        { account: 'in', doc: 'maps' },
        { expect: 'A Short History of Maps' },
      ),
      e(
        'Open from account, signed out',
        'reader',
        { doc: 'maps', account: 'out' },
        { expect: 'Sign in to Clavis' },
      ),
      e(
        'Open from account, service offline',
        'reader',
        { account: 'in', doc: 'maps', api: 'offline' },
        { expect: 'Could not open' },
      ),
      e('Password required', 'reader', { pdf: 'encrypted' }, { expect: 'Password required' }),
      e(
        'Password: wrong password',
        'reader',
        { pdf: 'encrypted', do: steps('type:PDF password=nope', 'click:Open@2') },
        { expect: "isn't correct" },
      ),
      e('Scanned PDF (no text layer)', 'reader', { pdf: 'image-only' }, { expect: 'image-only' }),
      e('Damaged PDF', 'reader', { pdf: 'corrupt' }, { expect: 'damaged' }),
      e('Not a PDF', 'reader', { pdf: 'notpdf' }, { expect: 'Open PDF' }),
      e('Too large (over 100 MB)', 'reader', { pdf: 'toolarge' }, { expect: 'larger than 100 MB' }),
      e('Long document (100 pages)', 'reader', { pdf: 'long' }, { expect: 'of 100' }),
      e(
        'Links: confirmation before opening',
        'reader',
        { pdf: 'links', do: steps('clicksel:.linkAnnotation a') },
        { expect: 'Open this link?' },
      ),
      e(
        'Find bar',
        'reader',
        { pdf: 'attention', do: steps('click:Find', 'type:Find=memory') },
        { expect: 'Find' },
      ),
      e(
        'Highlights panel closed/open',
        'reader',
        { pdf: 'attention', do: steps('click:Highlights') },
        { expect: 'Highlights' },
      ),
      e(
        'Listen to document (playing)',
        'reader',
        { pdf: 'attention', do: steps('click:Play', 'wait:400') },
        { expect: 'Listen to document' },
      ),
      e(
        'Select text: toolbar over the PDF',
        'reader',
        { pdf: 'attention', do: steps('select:ephemeral', 'toolbar') },
        { expect: 'Attention', note: 'The Clavis toolbar appears next to the selected word.' },
      ),
      e(
        'Select text: Explain card in the reader',
        'reader',
        { pdf: 'attention', do: steps('select:ephemeral', 'toolbar:explain', 'wait:1500') },
        { expect: 'Attention' },
      ),
    ],
  },
  {
    id: 'sidepanel',
    title: 'Side panel',
    blurb:
      'Chrome opens it beside a web page. Here it is its own tab, loaded with an explanation of "ephemeral" (or a sentence for Simplify).',
    entries: [
      e(
        'Core tab (meaning, definition, examples)',
        'sidepanel',
        { tab: '7' },
        { expect: 'Meaning here' },
      ),
      e('Roots tab', 'sidepanel', { tab: '7', do: steps('click:Roots') }, { expect: 'Greek' }),
      e(
        'Related words tab',
        'sidepanel',
        { tab: '7', do: steps('click:Related words') },
        { expect: 'Similar words' },
      ),
      e('Translate tab (not loaded yet)', 'sidepanel', { tab: '7' }, { expect: 'not loaded' }),
      e(
        'Translate tab: loaded',
        'sidepanel',
        { tab: '7', do: steps('click:Load Translate', 'wait:1500') },
        { expect: 'Translation into' },
      ),
      e(
        'Translate tab: loading',
        'sidepanel',
        { tab: '7', ai: 'slow', do: steps('click:Load Translate') },
        { expect: 'Loading' },
      ),
      e(
        'Translate tab: rate limited',
        'sidepanel',
        { tab: '7', ai: 'ratelimit', do: steps('click:Load Translate', 'wait:1500') },
        { expect: 'rate limit' },
      ),
      e(
        'Translate tab: key not accepted',
        'sidepanel',
        { tab: '7', ai: 'badkey', do: steps('click:Load Translate', 'wait:1500') },
        { expect: "didn't accept" },
      ),
      e(
        'Translate tab: offline',
        'sidepanel',
        { tab: '7', ai: 'offline', do: steps('click:Load Translate', 'wait:1500') },
        { expect: 'reach Groq' },
      ),
      e(
        'Sentence selected: Simplify tab',
        'sidepanel',
        { tab: '7', sel: 'sentence', do: steps('click:Load Simplify', 'wait:1500') },
        { expect: 'Simpler version' },
      ),
      e(
        'Sentence selected: Grammar tab (flag off in the shipped build)',
        'sidepanel',
        { tab: '7', sel: 'sentence', features: 'grammar', do: steps('click:Grammar', 'wait:1500') },
        {
          expect: 'Grammar',
          note: 'FEATURES.grammarTab is false in the shipped extension; the preview turns it on.',
        },
      ),
      e(
        'No key: panel asks to connect',
        'sidepanel',
        { tab: '7', key: 'none', do: steps('click:Load Translate', 'wait:1500') },
        { expect: 'Connect' },
      ),
      e(
        'Nothing to show ("select the text again")',
        'sidepanel',
        { tab: '7', panel: 'none' },
        { expect: 'No explanation to show' },
      ),
      e(
        'Opened from the card (the real hand-off)',
        'article',
        { select: 'word', explain: '1', do: steps('wait:1500', 'click:Open in side panel') },
        { note: 'Opens the panel in a new tab, carrying the explanation.' },
      ),
    ],
  },
  {
    id: 'content',
    title: 'Selection toolbar and explanation card (on a web page)',
    blurb:
      'A sample article with the real content script. Select text with the mouse, or use these links to preselect.',
    entries: [
      e('Sample article (select text yourself)', 'article', {}, { expect: 'How attention shapes' }),
      e('Toolbar: a selected word', 'article', { select: 'word' }, { expect: 'Lookup' }),
      e(
        'Toolbar: Save a word in place (no card), filled bookmark when saved',
        'article',
        {
          select: 'word',
          library: 'empty',
          do: steps('wait:1500', 'click:Save word', 'wait:3000'),
        },
        {
          expect: 'Saved',
          note: 'Save looks the word up in the background and keeps it; the card does not open. Use library=empty so the word is not already saved.',
        },
      ),
      e(
        'Toolbar: Save with the first-send confirmation still owed (opens the card)',
        'article',
        {
          select: 'word',
          library: 'empty',
          disclosure: 'pending',
          do: steps('wait:1500', 'click:Save word'),
        },
        { expect: 'Send to Groq' },
      ),
      e(
        'Card: ask about the word (saves it, chat appears in the card and the Library)',
        'article',
        {
          select: 'word',
          library: 'empty',
          explain: '1',
          do: steps('wait:2500', 'type:Your question=Where does it come from?', 'click:Ask'),
        },
        { expect: 'Ask about this word' },
      ),
      e(
        'Toolbar: a selected sentence (no Save)',
        'article',
        { select: 'sentence' },
        { expect: 'Lookup' },
      ),
      e('Toolbar: a selected passage', 'article', { select: 'passage' }, { expect: 'Lookup' }),
      e(
        'Toolbar: selection too long',
        'article',
        { select: 'toolong' },
        { expect: 'Selection too long' },
      ),
      e(
        'Toolbar: notice (cannot read an embedded frame)',
        'article',
        { do: steps('notice') },
        { expect: "can't read text inside this embedded frame" },
      ),
      e(
        'Card: explanation (Core tab)',
        'article',
        { select: 'word', explain: '1' },
        { expect: 'Meaning here' },
      ),
      e(
        'Card: loading',
        'article',
        { select: 'word', explain: '1', ai: 'slow' },
        { expect: 'Explaining' },
      ),
      e(
        'Card: no Groq key',
        'article',
        { select: 'word', explain: '1', key: 'none' },
        { expect: 'Connect Groq' },
      ),
      e(
        'Card: first-send disclosure',
        'article',
        { select: 'word', explain: '1', disclosure: 'pending' },
        { expect: 'Send this to Groq?' },
      ),
      e(
        'Card: rate limited',
        'article',
        { select: 'word', explain: '1', ai: 'ratelimit' },
        { expect: 'rate limit was reached' },
      ),
      e(
        'Card: key not accepted',
        'article',
        { select: 'word', explain: '1', ai: 'badkey' },
        { expect: 'Update key' },
      ),
      e(
        'Card: offline',
        'article',
        { select: 'word', explain: '1', ai: 'offline' },
        { expect: 'reach Groq' },
      ),
      e(
        'Card: unreadable answer',
        'article',
        { select: 'word', explain: '1', ai: 'badjson' },
        { expect: "Couldn't format" },
      ),
      e(
        'Card: Roots tab',
        'article',
        { select: 'word', explain: '1', do: steps('wait:1200', 'click:Roots') },
        { expect: 'Greek' },
      ),
      e(
        'Card: Related words tab',
        'article',
        { select: 'word', explain: '1', do: steps('wait:1200', 'click:Related words') },
        { expect: 'Similar words' },
      ),
      e(
        'Card: Translate tab',
        'article',
        { select: 'word', explain: '1', do: steps('wait:1200', 'click:Translate') },
        { expect: 'Translation into' },
      ),
      e(
        'Card: Save word (saved)',
        'article',
        { select: 'word', explain: '1', do: steps('wait:1200', 'click:Save word', 'wait:800') },
        { expect: 'Saved' },
      ),
      e(
        'Card: sentence selected (Simplify tab)',
        'article',
        { select: 'sentence', explain: '1', do: steps('wait:1200', 'click:Simplify') },
        { expect: 'Simpler version' },
      ),
      e(
        'Card: passage selected',
        'article',
        { select: 'passage', explain: '1' },
        { expect: 'Passage' },
      ),
      e(
        'Toolbar: Listen (speaking)',
        'article',
        { select: 'word', do: steps('click:Speak', 'wait:500') },
        { expect: 'Lookup' },
      ),
      e(
        'Toolbar: Listen with no voice installed',
        'article',
        { select: 'word', voices: 'none', do: steps('click:Speak', 'wait:1500') },
        { expect: 'Lookup' },
      ),
    ],
  },
  {
    id: 'practice',
    title: 'Practice page',
    entries: [
      e('Practice (key connected)', 'practice', {}, { expect: 'Try Clavis here' }),
      e('Practice (no key)', 'practice', { key: 'none' }, { expect: 'Connect' }),
      e(
        'Practice: toolbar shown for a selection',
        'practice',
        { do: steps('wait:300', 'click:Show the toolbar') },
        { expect: 'Try Clavis here' },
      ),
    ],
  },
  {
    id: 'dashboard',
    title: 'Web dashboard',
    blurb:
      'A separate app: start it with the "dashboard" launch entry (port 5173) and the API on 8787. Not part of this preview.',
    entries: [
      e('Dashboard home', '', {}, { external: 'http://localhost:5173/' }),
      e('Saved words', '', {}, { external: 'http://localhost:5173/words' }),
      e('Documents', '', {}, { external: 'http://localhost:5173/documents' }),
      e('Account', '', {}, { external: 'http://localhost:5173/account' }),
      e('Privacy', '', {}, { external: 'http://localhost:5173/privacy' }),
    ],
  },
];

export function hrefFor(entry: Entry, base: URLSearchParams): string {
  if (entry.external !== undefined) return entry.external;
  const query = new URLSearchParams(base);
  for (const [key, value] of Object.entries(entry.params ?? {})) query.set(key, value);
  const text = query.toString();
  return `/screens/${entry.screen}.html${text === '' ? '' : `?${text}`}${entry.hash === undefined ? '' : `#${entry.hash}`}`;
}
