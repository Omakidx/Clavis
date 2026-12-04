import { t } from '../../lib/i18n';

export interface ProfileRowProps {
  email?: string | undefined;
  displayName?: string | undefined;
}

/** Up to two letters from the name (first and last word), else the email's first letter. */
export function profileInitials(displayName?: string, email?: string): string {
  const words = (displayName ?? '').trim().split(/\s+/u).filter(Boolean);
  const letters =
    words.length > 1
      ? [words[0], words[words.length - 1]]
      : words.length === 1
        ? [words[0]]
        : email
          ? [email]
          : [];
  return letters
    .map((w) => Array.from(w ?? '')[0] ?? '')
    .join('')
    .toLocaleUpperCase();
}

/** The signed-in account: an initials avatar, the Google name, and the email under it. */
export function ProfileRow({ email, displayName }: ProfileRowProps) {
  const name = displayName?.trim() ? displayName.trim() : undefined;
  const initials = profileInitials(name, email);
  return (
    <div className="clavis-account__profile" data-testid="account-profile">
      <span className="clavis-account__avatar" aria-hidden="true">
        {initials}
      </span>
      <div className="clavis-account__identity">
        {name ? (
          <p className="clavis-account__name" data-testid="account-name" dir="auto">
            {name}
          </p>
        ) : null}
        <p className="clavis-account__email" data-testid="account-email">
          {t('accountSignedInAs', email ?? name ?? '')}
        </p>
      </div>
    </div>
  );
}
