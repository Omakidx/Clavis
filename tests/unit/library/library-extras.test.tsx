// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { browser } from 'wxt/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installCatalog } from '../ui-client/support';

vi.mock('../../../lib/config/constants', async (original) => {
  const real = await original<typeof import('../../../lib/config/constants')>();
  return { ...real, FEATURES: { ...real.FEATURES, accountSync: true } };
});

import { Library } from '../../../components/library/Library';
import { filterByDate } from '../../../components/library/SavedWords';
import { putCover } from '../../../lib/data/covers';
import { saveProgress } from '../../../lib/data/documents';
import { putWord } from '../../../lib/data/words';
import { KEY_A, KEY_B, sampleWord } from '../data/fixtures';

const out = { signedIn: () => Promise.resolve(false) };
const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

let signedIn = false;
const sent: { type: string; [key: string]: unknown }[] = [];

beforeEach(() => {
  installCatalog();
  sent.length = 0;
  signedIn = false;
  window.location.hash = '';
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(((message: {
    type: string;
    [key: string]: unknown;
  }) => {
    sent.push(message);
    if (message.type === 'ACCOUNT_GET_STATUS') {
      return Promise.resolve({
        ok: true,
        data: {
          enabled: true,
          signedIn,
          sync: signedIn
            ? { state: 'idle', pending: 0, rejected: 0, lastSyncAt: NOW }
            : { state: 'idle', pending: 0, rejected: 0 },
        },
      });
    }
    if (message.type === 'GET_PUBLIC_SETTINGS') {
      return Promise.resolve({
        ok: true,
        data: {
          hasKey: true,
          disclosureAccepted: true,
          explanationLanguage: 'en',
          readingLevel: 'standard',
          tooltipBehavior: 'on-demand',
          ttsRate: 1.25,
        },
      });
    }
    if (message.type === 'TTS_SPEAK') {
      return Promise.resolve({
        ok: true,
        data: { state: 'started', engine: 'chrome-tts', remote: false },
      });
    }
    return Promise.resolve({ ok: true, data: {} });
  }) as never);
  vi.spyOn(browser.tabs, 'create').mockResolvedValue({} as never);
});
afterEach(async () => {
  cleanup();
  // Let replies to requests made while unmounting settle before the mocks go away.
  await new Promise((resolve) => setTimeout(resolve, 30));
  vi.restoreAllMocks();
});

const word = (text: string, daysAgo: number, key: string) =>
  putWord(key, sampleWord({ text, createdAt: NOW - daysAgo * DAY }), out);

describe('filterByDate', () => {
  const words = [
    { createdAt: NOW - 1000 },
    { createdAt: NOW - 3 * DAY },
    { createdAt: NOW - 20 * DAY },
    { createdAt: NOW - 400 * DAY },
  ] as never[];
  it('keeps the words saved inside each range', () => {
    expect(filterByDate(words, 'any', NOW)).toHaveLength(4);
    expect(filterByDate(words, 'today', NOW)).toHaveLength(1);
    expect(filterByDate(words, 'week', NOW)).toHaveLength(2);
    expect(filterByDate(words, 'month', NOW)).toHaveLength(3);
    expect(filterByDate(words, 'year', NOW).length).toBeLessThanOrEqual(3);
  });
});

describe('Saved words: date filter and pronounce', () => {
  it('combines the date range with the count and says filters found nothing', async () => {
    await word('bank', 0.01, KEY_A);
    await word('river bend', 20, KEY_B);
    const user = userEvent.setup();
    render(<Library />);
    await screen.findAllByTestId('library-item');
    expect(screen.getByTestId('library-count')).toHaveTextContent('2 saved');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Saved date' }), 'Last 7 days');
    expect(screen.getAllByTestId('library-item')).toHaveLength(1);
    expect(screen.getByTestId('library-count')).toHaveTextContent('1 saved');
    await user.click(screen.getByRole('button', { name: 'PDFs' }));
    expect(screen.getByTestId('library-no-match')).toHaveTextContent(
      'No saved words match these filters.',
    );
  });

  it('pronounces a word from its card without opening it, with the saved speed', async () => {
    await word('bank', 1, KEY_A);
    const user = userEvent.setup();
    render(<Library />);
    const button = await screen.findByRole('button', { name: 'Pronounce bank' });
    // Valid markup: the speaker is a sibling of the open button, never inside it.
    expect(within(screen.getByTestId('library-item')).queryByRole('button')).toBeNull();
    await user.click(button);
    await waitFor(() => expect(sent.some((m) => m.type === 'TTS_SPEAK')).toBe(true));
    const speak = sent.find((m) => m.type === 'TTS_SPEAK')!;
    expect(speak).toMatchObject({ text: 'bank', rate: 1.25 });
    expect(screen.queryByTestId('library-detail')).toBeNull();
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('has the same control in the word view', async () => {
    await word('bank', 1, KEY_A);
    const user = userEvent.setup();
    render(<Library />);
    await user.click(await screen.findByTestId('library-item'));
    const detail = screen.getByTestId('library-detail');
    expect(within(detail).getByRole('button', { name: 'Pronounce bank' })).toBeInTheDocument();
  });
});

describe('Header note', () => {
  it('signed out: keeps the device note and links to Settings > Account', async () => {
    const user = userEvent.setup();
    render(<Library />);
    const note = await screen.findByTestId('library-sync-note');
    await waitFor(() => expect(note).toHaveTextContent('stored on this device only'));
    await user.click(within(note).getByRole('button', { name: 'Sign in to sync' }));
    expect(browser.tabs.create).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('options.html#section-account') }),
    );
  });

  it('signed in: says it is in the account, with the last sync time', async () => {
    signedIn = true;
    render(<Library />);
    const note = await screen.findByTestId('library-sync-note');
    expect(note).toHaveTextContent('Also saved to your account.');
    expect(note).toHaveTextContent(/Synced /);
    expect(note).not.toHaveTextContent('this device only');
  });
});

describe('Documents: covers', () => {
  it('shows a stored cover as an image and the PDF icon where there is none', async () => {
    window.location.hash = '#documents';
    const A = 'a'.repeat(64);
    const B = 'b'.repeat(64);
    for (const fp of [A, B]) {
      await saveProgress(
        fp,
        {
          title: fp === A ? 'With cover' : 'No cover',
          pageCount: 2,
          fileBytes: 5,
          lastPage: 1,
          pageOffset: 0,
        },
        out,
      );
    }
    await putCover(A, { blob: new Blob(['x'], { type: 'image/webp' }), width: 240, height: 320 });
    URL.createObjectURL = vi.fn(() => 'blob:cover') as never;
    URL.revokeObjectURL = vi.fn() as never;
    render(<Library />);
    const cards = await screen.findAllByTestId('library-doc');
    await waitFor(() => expect(document.querySelectorAll('.library-cover__img')).toHaveLength(1));
    expect(document.querySelectorAll('.library-cover__fallback')).toHaveLength(cards.length - 1);
    expect(document.querySelector('.library-cover__img')).toHaveAttribute('alt', '');
  });
});
