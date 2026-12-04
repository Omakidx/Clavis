/** @jsxImportSource preact */
import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { isTrustedEvent } from '../../lib/selection/trust';
import { describeError } from '../../lib/ui-client/errors';
import { sendIcon } from '../tooltip/icons';
import type { ChatBackend } from './backend';

/** A question is at most this long (MAX_CHAT_QUESTION_CHARS in lib/contracts/words.ts). */
const MAX_QUESTION_CHARS = 2000;

interface Message {
  role: 'user' | 'assistant';
  text: string;
}

interface Props {
  chat: ChatBackend;
  /** The word's text: the background names the word by its hash, never by a key from here. */
  word: string;
  /** Save the word first when it is not saved yet; resolves to whether it is (not) saved now. */
  ensureSaved(): Promise<boolean>;
  newId(): string;
  /** Tell the polite live region what happened. */
  announce(message: string): void;
  reposition(): void;
  /**
   * A tab of the card is still loading. The card shares one AI request slot with its chat, so a
   * question now would stop that answer (and a new tab would stop the question): Ask waits.
   */
  busy: boolean;
}

/**
 * "Ask about this word": a question box under the answer. Asking saves the word first (if it is not
 * saved) and keeps the chat with it, so it shows in the Library. Only this card's own messages are
 * shown: the background returns the new answer and never a stored chat. Plain text only (D-10).
 */
export function CardChat({ chat, word, ensureSaved, newId, announce, reposition, busy }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // The request this box is waiting for; a stopped or abandoned one is ignored when it answers.
  const askingRef = useRef<string | null>(null);

  // The newest message stays in view, and the card re-fits.
  useEffect(() => {
    const list = log.current;
    list?.scrollTo?.({ top: list.scrollHeight });
    reposition();
  }, [messages, asking, error, reposition]);
  // Leaving the card stops a question that is still on its way.
  useEffect(
    () => () => {
      if (askingRef.current !== null) chat.cancel(askingRef.current);
    },
    [chat],
  );
  const send = (): void => {
    const question = draft.trim();
    if (question === '' || asking !== null || busy) return;
    const requestId = newId();
    askingRef.current = requestId;
    setAsking(requestId);
    setError('');
    void (async () => {
      const saved = await ensureSaved();
      if (askingRef.current !== requestId) return;
      if (!saved) {
        askingRef.current = null;
        setAsking(null);
        setError(t('cardChatNotSaved'));
        return;
      }
      const reply = await chat.ask(requestId, word, question);
      if (askingRef.current !== requestId) return;
      askingRef.current = null;
      setAsking(null);
      if (reply.kind === 'answer') {
        setMessages((all) => [
          ...all,
          { role: 'user', text: question },
          { role: 'assistant', text: reply.text },
        ]);
        setDraft('');
        announce(t('libraryChatAnswered'));
        input.current?.focus({ preventScroll: true });
        return;
      }
      // Another request of this card took the shared slot: a stop, not a failure.
      if (reply.kind === 'error' && reply.code === 'REQUEST_CANCELLED') {
        announce(t('cardChatStopped'));
        setError(t('cardChatStopped'));
        return;
      }
      setError(
        reply.kind === 'disclosure'
          ? t('cardChatDisclosure')
          : describeError(reply.code, reply.retryAfterMs, reply.reason).message,
      );
    })();
  };

  const stop = (): void => {
    const id = askingRef.current;
    askingRef.current = null;
    setAsking(null);
    if (id !== null) chat.cancel(id);
    announce(t('cardChatStopped'));
  };

  return (
    <section class="ec__chat" aria-labelledby="ec-chat-title" data-clavis="card-chat">
      {/* Not a heading: the card sits inside pages whose own heading levels it cannot know. */}
      <p class="ec__chat-title" id="ec-chat-title">
        {t('libraryChatTitle')}
      </p>
      {messages.length === 0 ? null : (
        <div class="ec__log" ref={log} role="log" aria-label={t('libraryChatLog', word)}>
          {messages.map((message, index) => (
            <p
              key={index}
              class={`ec__msg ec__msg--${message.role}`}
              dir="auto"
              data-role={message.role}
            >
              {message.text}
            </p>
          ))}
        </div>
      )}
      {error === '' ? null : (
        <p class="ec__chat-error" role="alert" data-clavis="card-chat-error">
          {error}
        </p>
      )}
      <div class="ec__ask">
        <textarea
          ref={input}
          class="ec__input"
          rows={1}
          maxLength={MAX_QUESTION_CHARS}
          value={draft}
          readOnly={asking !== null}
          aria-label={t('libraryChatInputLabel')}
          placeholder={t('libraryChatInputLabel')}
          data-clavis="card-chat-input"
          onInput={(event) => setDraft((event.target as HTMLTextAreaElement).value)}
          onKeyDown={(event) => {
            // Enter sends, Shift+Enter is a new line; Escape is left to the toolbar as everywhere.
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
              event.preventDefault();
              if (isTrustedEvent(event)) send();
            }
          }}
        />
        {asking !== null ? (
          <button
            type="button"
            class="ec__btn ec__send"
            data-clavis="card-chat-stop"
            onClick={(event) => isTrustedEvent(event) && stop()}
          >
            {t('libraryChatStop')}
          </button>
        ) : (
          <button
            type="button"
            class="ec__btn ec__btn--primary ec__send"
            data-clavis="card-chat-send"
            aria-label={t('libraryChatSend')}
            title={t('libraryChatSend')}
            aria-disabled={draft.trim() === '' || busy ? 'true' : undefined}
            onClick={(event) => isTrustedEvent(event) && send()}
          >
            {sendIcon(h)}
          </button>
        )}
      </div>
      {asking === null ? null : (
        <p class="ec__hint ec__chat-wait" role="status" data-clavis="card-chat-asking">
          {t('libraryChatSending')}
        </p>
      )}
      <p class="ec__hint ec__chat-note" data-clavis="card-chat-note">
        {busy ? t('cardChatWait') : t('cardChatSavesNote')}
      </p>
    </section>
  );
}
