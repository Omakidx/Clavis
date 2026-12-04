/**
 * Boots one preview page: installs the stand-in browser and network, starts the REAL background
 * (lib/router, exactly as entrypoints/background.ts wires it) inside the page, seeds storage and
 * the local database for the scenario, then lets the caller mount the entrypoint.
 */
import {
  browser,
  contentSender,
  extensionSender,
  runAsBackground,
  sendAs,
  setPage,
} from './shims/browser';
import { installNetwork } from './shims/network';
import { answerExplain } from './shims/canned';
import { MESSAGE_VERSION } from '../lib/config/constants';
import { registerBackground } from '../lib/router/register';
import { lockDownStorage } from '../lib/security/storage-lockdown';
import { createSettingsStore } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storage/keys';
import { openSelectionMessage } from '../lib/site-access/messages';
import { scenario } from './env';
import { seedLibrary } from './seed';
import { runSteps } from './steps';
import { samplePdfs } from './sample-pdf';
import { FEATURES } from '../lib/config/constants';
import { closeDb } from '../lib/data/db';
import { setStorageState } from '../lib/data/documents';

const FAKE_KEY = 'gsk_PreviewKey0000000000000000000000000000000000abcd';
const v = MESSAGE_VERSION;

async function seedSidePanel(): Promise<void> {
  const panel = new URLSearchParams(location.search).get('panel') ?? 'core';
  if (panel === 'none') return;
  let handoff: unknown;
  if (panel === 'stash') {
    try {
      const raw = localStorage.getItem('clavis-preview.panel-handoff');
      handoff = raw === null ? undefined : JSON.parse(raw);
    } catch {
      handoff = undefined;
    }
  }
  if (handoff === undefined) {
    const sentence = new URLSearchParams(location.search).get('sel') === 'sentence';
    const text = sentence
      ? 'Serendipity, in this sense, is not luck alone but the habit of leaving the margins of a page open for ideas that were not invited.'
      : 'ephemeral';
    const before = sentence ? '' : 'Attention is the ';
    const after = sentence
      ? ' Researchers describe working memory as a small workbench rather than a warehouse.'
      : ' spotlight of the mind. What we notice is rarely what is most important.';
    const messages = [{ content: `<selected_text_x>${text}</selected_text_x>` }];
    const base = { provider: 'groq', model: 'openai/gpt-oss-20b' };
    const core = answerExplain('core', messages) as Record<string, unknown>;
    const results: Record<string, unknown>[] = [
      { requestId: crypto.randomUUID(), mode: 'core', ...core, ...base },
    ];
    if (!sentence) {
      const ety = answerExplain('etymology', messages) as { overview: string; confidence: string };
      const rel = answerExplain('related_words', messages) as {
        synonyms: string[];
        antonyms: string[];
      };
      results.push(
        {
          requestId: crypto.randomUUID(),
          mode: 'etymology',
          title: text,
          summary: ety.overview.slice(0, 160),
          etymology: ety,
          ...base,
        },
        {
          requestId: crypto.randomUUID(),
          mode: 'related_words',
          title: text,
          summary: 'Synonyms and antonyms',
          synonyms: rel.synonyms,
          antonyms: rel.antonyms,
          ...base,
        },
      );
    }
    handoff = {
      snapshot: {
        selectionId: crypto.randomUUID(),
        source: 'webpage',
        kind: sentence ? 'sentence' : 'word',
        text,
        ...(before === '' ? {} : { contextBefore: before }),
        contextAfter: after,
        languageHint: 'en',
      },
      active: 'core',
      results,
    };
  }
  const tab = Number(new URLSearchParams(location.search).get('tab') ?? '7');
  const reply = (await sendAs(contentSender(), { v, type: 'OPEN_SIDE_PANEL', handoff })) as {
    ok?: boolean;
  };
  if (reply?.ok !== true) console.warn('[preview] side panel hand-off was refused', reply);
  void tab;
}

export async function boot(screen: string): Promise<void> {
  setPage(screen, screen === 'article' ? 'content' : 'extension');
  document.documentElement.dataset['clavisPreview'] = screen;
  await installNetwork();

  runAsBackground(() => {
    void lockDownStorage();
    registerBackground();
  });

  // Settings: defaults, a couple of disabled sites, onboarding finished (or not).
  const settings = createSettingsStore({ area: browser.storage.local });
  await settings.updatePreferences({ disabledSites: ['mail.example.com', 'bank.example.org'] });
  if (scenario.setup === 'done') {
    if (scenario.disclosure === 'accepted') await settings.acceptDisclosure();
    await settings.updateOnboarding({
      completed: true,
      siteAccessChoice: scenario.site === 'on' ? 'granted' : 'declined',
    });
  }

  // The Groq key goes through the real route (so its masked status and model list are real too).
  const wanted = { key: scenario.key, signin: scenario.signin, ai: scenario.ai, api: scenario.api };
  scenario.signin = 'ok';
  scenario.ai = 'ok';
  scenario.api = 'ok';
  if (wanted.key !== 'none') {
    scenario.key = 'set';
    const reply = (await sendAs(extensionSender('options'), {
      v,
      type: 'SET_API_KEY',
      apiKey: FAKE_KEY,
      storage: 'local',
    })) as { ok?: boolean };
    if (reply?.ok !== true) console.warn('[preview] could not store the preview key', reply);
    scenario.key = wanted.key;
    // A key Groq has since refused: the saved status becomes "not accepted", as after a failed Test connection.
    if (wanted.key === 'invalid')
      await sendAs(extensionSender('options'), { v, type: 'TEST_API_KEY' });
  }

  const wantsAccount = scenario.account === 'in';
  await seedLibrary({ empty: scenario.library === 'empty' });

  if (wantsAccount) {
    const reply = (await sendAs(extensionSender('options'), { v, type: 'ACCOUNT_SIGN_IN' })) as {
      ok?: boolean;
    };
    if (reply?.ok !== true) console.warn('[preview] preview sign-in failed', reply);
    // Signing in forgets which files the account holds (the next pull would tell); say that the maps PDF is stored.
    if (scenario.library === 'full') {
      await new Promise((resolve) => setTimeout(resolve, 900));
      await setStorageState((await samplePdfs()).maps.fingerprint, 'stored');
    }
  } else if (scenario.notice === 'session-ended') {
    await browser.storage.local.set({
      [STORAGE_KEYS.accountNotice]: { v: 1, data: 'session-ended' },
    });
  }
  scenario.signin = wanted.signin;
  scenario.ai = wanted.ai;
  scenario.api = wanted.api;

  if (screen === 'sidepanel') await seedSidePanel();

  // ?features=grammar turns on a tab that the shipped build hides (FEATURES.grammarTab is false).
  if (new URLSearchParams(location.search).get('features') === 'grammar') {
    (FEATURES as { grammarTab: boolean }).grammarTab = true;
  }

  // ?doc=maps|attention names a sample document by nickname (its real id is a hash computed here).
  const doc = new URLSearchParams(location.search).get('doc');
  if (doc === 'maps' || doc === 'attention') {
    const pdfs = await samplePdfs();
    const next = new URL(location.href);
    next.searchParams.set('doc', pdfs[doc].fingerprint);
    history.replaceState(null, '', next);
  }

  await limitDatabase();
}

/** ?idb=slow|fail: from now on the local database opens late or not at all (library loading / error states). */
async function limitDatabase(): Promise<void> {
  if (scenario.idb === 'ok') return;
  await closeDb();
  const real = indexedDB;
  const wrapper = {
    open(name: string, version?: number) {
      const fake: Record<string, unknown> = {
        result: undefined,
        error: null,
        readyState: 'pending',
      };
      setTimeout(
        () => {
          if (scenario.idb === 'fail') {
            fake['error'] = new DOMException('The preview made the database fail.', 'UnknownError');
            (fake['onerror'] as (() => void) | undefined)?.();
            return;
          }
          const request = real.open(name, version);
          request.onerror = () => {
            fake['error'] = request.error;
            (fake['onerror'] as (() => void) | undefined)?.();
          };
          request.onsuccess = () => {
            fake['result'] = request.result;
            (fake['onsuccess'] as (() => void) | undefined)?.();
          };
        },
        scenario.idb === 'slow' ? 5000 : 50,
      );
      return fake as unknown as IDBOpenDBRequest;
    },
    deleteDatabase: (name: string) => real.deleteDatabase(name),
  };
  Object.defineProperty(globalThis, 'indexedDB', { value: wrapper, configurable: true });
}

async function readerFile(name: string): Promise<File | null> {
  const pdfs = await samplePdfs();
  if (name === 'attention' || name === 'maps') {
    const sample = pdfs[name];
    return new File([sample.bytes as BlobPart], sample.fileName, { type: 'application/pdf' });
  }
  if (name === 'toolarge') {
    // 101 references to one 1 MiB chunk: over the 100 MiB limit without holding that much memory.
    const chunk = new Blob([new ArrayBuffer(1024 * 1024)]);
    return new File(
      Array.from({ length: 101 }, () => chunk),
      'huge-scan.pdf',
      { type: 'application/pdf' },
    );
  }
  if (name === 'notpdf')
    return new File(['just some text'], 'notes.pdf', { type: 'application/pdf' });
  const file = { long: 'text-100pages' }[name] ?? name;
  const response = await fetch(`/fixtures/pdf/${file}.pdf`);
  if (!response.ok) return null;
  return new File([await response.blob()], `${file}.pdf`, { type: 'application/pdf' });
}

/** After the entrypoint mounted: open a sample PDF in the reader (?pdf=), then run the scripted steps (?do=). */
export async function afterMount(screen: string): Promise<void> {
  const pdf = new URLSearchParams(location.search).get('pdf');
  if (screen === 'reader' && pdf !== null) {
    const file = await readerFile(pdf);
    const deadline = Date.now() + 8000;
    let input: HTMLInputElement | null = null;
    while (input === null && Date.now() < deadline) {
      input = document.querySelector<HTMLInputElement>('[data-testid="file-input"]');
      if (input === null) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (file !== null && input !== null) {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
  await runSteps();
}

/** The article page runs the real content script (entrypoints/observer.ts) like Chrome would, then optionally selects text. */
export async function startArticle(): Promise<void> {
  (await import('../entrypoints/observer.ts')).default.main();
  const choice = new URLSearchParams(location.search).get('select');
  if (choice === 'toolong') {
    // More text than Clavis sends in one request: the toolbar offers to use the first part.
    const long = document.createElement('p');
    long.id = 'p-long';
    long.textContent = 'A very long passage that keeps going. '.repeat(120);
    document.querySelector('main')?.append(long);
  }
  const target =
    choice === 'word'
      ? 'w-ephemeral'
      : choice === 'sentence'
        ? 's-serendipity'
        : choice === 'passage'
          ? 'p3'
          : choice === 'toolong'
            ? 'p-long'
            : null;
  const node = target === null ? null : document.getElementById(target);
  if (node !== null) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    // The context-menu path: the background asks the page to show its toolbar for the current selection.
    const explain = new URLSearchParams(location.search).get('explain') === '1';
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const reply = (await browser.tabs.sendMessage(
        7,
        openSelectionMessage(explain ? { explain: true } : {}),
      )) as { shown?: boolean } | undefined;
      if (reply?.shown === true) break;
      // The toolbar can be busy loading or the selection not yet seen: try again shortly.
      await new Promise((resolve) => setTimeout(resolve, 400));
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }
  await runSteps();
}
