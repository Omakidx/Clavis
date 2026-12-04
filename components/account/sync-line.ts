import { t } from '../../lib/i18n';
import type { SyncStatusView } from '../../lib/contracts/account';

/** Short, readable sync time in the browser's locale, e.g. "Nov 29, 2026, 3:38 PM". */
const SYNC_TIME = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** One line for how sync is doing (localized). */
export function syncLine(sync: SyncStatusView): string {
  if (sync.state === 'syncing') return t('accountSyncing');
  if (sync.state === 'offline') return t('accountSyncOffline');
  if (sync.state === 'error') return t('accountSyncError');
  if (sync.lastSyncAt === undefined) return t('accountSyncNever');
  return t('accountSyncDone', SYNC_TIME.format(new Date(sync.lastSyncAt)));
}
