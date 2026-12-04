import { ChatData } from '../../../shared/api-contract/records';
import { GroqError } from '../../ai/errors';
import type { ChatOptions, ChatReply } from '../../ai/groq';
import type { ChatMessage } from '../../ai/prompts';
import { buildWordChatPrompt } from '../../ai/prompts';
import { EXTENSION_PAGES } from '../../config/constants';
import type { MessageReply } from '../../contracts';
import type { WordChatResult } from '../../contracts/words';
import { appendChatPair, listChat, MAX_MESSAGES_PER_WORD } from '../../data/chat';
import type { LocalWord } from '../../data/db';
import { getWord } from '../../data/words';
import { wordKey as computeWordKey } from '../../../shared/api-contract/words';
import { logger } from '../../security/logger';
import { StorageUnavailableError } from '../../storage';
import type { AiGuard } from '../limiter';
import { failure, success } from '../replies';
import { senderKey } from '../limiter';
import type { RouteContext } from '../router';
import { mayTouch } from './words';
import { NOT_READY_CODE, evaluateReadiness, type ReadinessDeps } from './ai';
import type { KeyService } from './key';

/**
 * WORD_CHAT_SEND and WORD_CHAT_CANCEL (S-05, docs/clavis-sync-design.md 7.6). Only the library
 * page may send (the route table), with the user's own Groq key and an acknowledged disclosure.
 * The whole chat lives in the background: the key is read here, used for one request and never
 * stored in a message record or sent anywhere but Groq (S-09).
 */

export interface ChatProvider {
  chat(messages: readonly ChatMessage[], options: ChatOptions): Promise<ChatReply>;
}

export interface ChatHandlerDeps extends ReadinessDeps {
  keyService: Pick<KeyService, 'markInvalid'>;
  provider: ChatProvider;
  guard: AiGuard;
  now?: () => number;
  newId?: () => string;
  /** Fixed delimiter suffix, for tests. */
  nonce?: string;
  /** A chat pair was written: wake the sync engine (it does nothing when signed out). */
  onLocalChange?: () => void;
}

/**
 * The limiter key of every library tab: they share one bucket (D-21's 20 per minute) and one
 * request in flight, like the tab-less pages (design 7.4).
 */
export const LIBRARY_LIMITER_KEY = `page:${EXTENSION_PAGES.library}`;

export function createChatHandlers(deps: ChatHandlerDeps) {
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? (() => crypto.randomUUID());

  /**
   * The messages a card session has written, per card document and word (security review L-2). A
   * card's Groq request carries only these as history, never the word's whole stored chat, so a
   * content script cannot have older library chat paraphrased back to it. Memory only, bounded.
   */
  const cardSessions = new Map<string, Set<string>>();
  const MAX_CARD_SESSIONS = 200;
  const sessionOf = (sender: RouteContext['sender'], wordKey: string): Set<string> => {
    const key = `${senderKey(sender)}|${sender.frameId ?? 0}|${sender.documentId ?? ''}|${wordKey}`;
    let ids = cardSessions.get(key);
    if (ids === undefined) {
      ids = new Set();
      cardSessions.set(key, ids);
      if (cardSessions.size > MAX_CARD_SESSIONS) {
        const oldest = cardSessions.keys().next().value;
        if (oldest !== undefined) cardSessions.delete(oldest);
      }
    }
    return ids;
  };

  /**
   * One question about a saved word: the rules both senders share. `limiterKey` is the sender's
   * bucket and in-flight slot; `allowed` lets a caller refuse a word before anything is sent (a
   * refusal looks like a missing word); `session` limits the history sent to Groq to these message
   * ids (a card), and receives the ids of the pair written.
   */
  async function ask(
    payload: { requestId: string; wordKey: string; message: string },
    limiterKey: string,
    allowed: (word: LocalWord) => boolean = () => true,
    session?: Set<string>,
  ): Promise<MessageReply<WordChatResult>> {
    {
      const { requestId, wordKey, message } = payload;
      const decision = deps.guard.buckets.take(limiterKey);
      if (!decision.ok) {
        return failure('RATE_LIMITED', {
          requestId,
          retryAfterMs: decision.retryAfterMs,
          reason: 'local-limit',
        });
      }
      // Registered before the key is read: a key change that lands meanwhile aborts this request.
      const inFlight = deps.guard.inFlight.begin(limiterKey, requestId);
      let apiKey: string | undefined;
      try {
        const readiness = await evaluateReadiness(deps);
        if (inFlight.signal.aborted) return failure('REQUEST_CANCELLED', { requestId });
        if (readiness.state === 'disclosure_required') {
          // The library shows the first-send prompt, calls ACCEPT_DISCLOSURE and sends again.
          return failure('SETUP_REQUIRED', { requestId, reason: 'disclosure' });
        }
        if (readiness.state !== 'ready') {
          return failure(NOT_READY_CODE[readiness.state], { requestId });
        }
        apiKey = readiness.apiKey;

        const word = await getWord(wordKey);
        if (word === undefined || !allowed(word)) return failure('NOT_FOUND', { requestId });
        const stored = await listChat(wordKey);
        const history = session === undefined ? stored : stored.filter((m) => session.has(m.id));
        // A question and its answer are two messages; the word keeps at most 200 (all stored ones).
        if (stored.length + 2 > MAX_MESSAGES_PER_WORD) {
          return failure('LIMIT_EXCEEDED', { requestId });
        }
        if (inFlight.signal.aborted) return failure('REQUEST_CANCELLED', { requestId });

        const reply = await deps.provider.chat(
          buildWordChatPrompt({
            word: word.text,
            meaning: word.meaning,
            contextBefore: word.contextBefore,
            contextAfter: word.contextAfter,
            history,
            question: message,
            explanationLanguage: readiness.explanationLanguage,
            readingLevel: readiness.readingLevel,
            ...(deps.nonce === undefined ? {} : { nonce: deps.nonce }),
          }),
          { apiKey, model: readiness.model, signal: inFlight.signal },
        );
        // Cancelled, or the key changed, while the answer was on its way: nothing is written.
        if (inFlight.signal.aborted) return failure('REQUEST_CANCELLED', { requestId });

        const createdAt = now();
        const user = { id: newId(), role: 'user' as const, content: message, createdAt };
        const assistant = {
          id: newId(),
          role: 'assistant' as const,
          content: reply.text,
          model: reply.model,
          createdAt: createdAt + 1,
        };
        // The record schema a push goes through: what is stored can always be synced.
        for (const { id: _id, ...record } of [user, assistant]) {
          if (!ChatData.safeParse({ ...record, wordKey }).success) {
            return failure('INTERNAL_ERROR', { requestId });
          }
        }
        try {
          await appendChatPair(wordKey, [user, assistant], { now });
          session?.add(user.id).add(assistant.id);
          deps.onLocalChange?.();
        } catch (error) {
          if (error instanceof Error && error.message === 'word-missing') {
            return failure('NOT_FOUND', { requestId });
          }
          if (error instanceof Error && error.message === 'chat-limit') {
            return failure('LIMIT_EXCEEDED', { requestId });
          }
          throw error;
        }
        return success(
          {
            userMessageId: user.id,
            assistant: {
              id: assistant.id,
              role: 'assistant',
              content: assistant.content,
              model: reply.model,
              createdAt: assistant.createdAt,
            },
          },
          requestId,
        );
      } catch (error) {
        if (error instanceof StorageUnavailableError) {
          return failure('STORAGE_UNAVAILABLE', { requestId });
        }
        if (!(error instanceof GroqError)) {
          logger.error('word_chat_unexpected_failure', { requestId });
          return failure('INTERNAL_ERROR', { requestId });
        }
        // FR-072: a rejected key flips the status to invalid but keeps every setting.
        if (error.code === 'INVALID_API_KEY' && apiKey !== undefined) {
          await deps.keyService.markInvalid(apiKey);
        }
        return failure(error.code, {
          requestId,
          retryAfterMs: error.retryAfterMs,
          httpStatus: error.status,
          forbiddenReason: error.forbiddenReason,
        });
      } finally {
        inFlight.end();
      }
    }
  }

  return {
    /** WORD_CHAT_SEND: the library, any of its words. */
    send(payload: {
      requestId: string;
      wordKey: string;
      message: string;
    }): Promise<MessageReply<WordChatResult>> {
      return ask(payload, LIBRARY_LIMITER_KEY);
    },

    /**
     * CARD_CHAT_SEND: a card host asks about the word it just saved. The key is derived here from
     * the word's text, and only a word this sender may touch is used (a web page: words saved from
     * its own origin). The sender's own AI bucket and single in-flight slot apply, like Lookup's.
     */
    async sendFromCard(
      payload: { requestId: string; text: string; message: string },
      context: RouteContext,
    ): Promise<MessageReply<WordChatResult>> {
      // Chat is kept (and synced) with the saved word: nothing is written from a private window.
      if (context.sender.tabIncognito === true) {
        return failure('PERMISSION_DENIED', { requestId: payload.requestId });
      }
      const wordKey = await computeWordKey(payload.text);
      return ask(
        { requestId: payload.requestId, wordKey, message: payload.message },
        senderKey(context.sender),
        (word) => mayTouch(word, context.sender),
        sessionOf(context.sender, wordKey),
      );
    },

    cancelFromCard(requestId: string, context: RouteContext): MessageReply<{ cancelled: boolean }> {
      return success(
        { cancelled: deps.guard.inFlight.cancel(senderKey(context.sender), requestId) },
        requestId,
      );
    },

    cancel(requestId: string): MessageReply<{ cancelled: boolean }> {
      return success(
        { cancelled: deps.guard.inFlight.cancel(LIBRARY_LIMITER_KEY, requestId) },
        requestId,
      );
    },
  };
}

export type ChatHandlers = ReturnType<typeof createChatHandlers>;
