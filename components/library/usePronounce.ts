import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { ttsEventMessageSchema } from '../../lib/contracts/speech';
import { t } from '../../lib/i18n';
import { api } from '../../lib/ui-client/api';

const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export interface Pronounce {
  /** The word key being spoken (from the press until the voice ends), or null. */
  speaking: string | null;
  /** Speak a saved word, or stop it if it is the one speaking. */
  toggle(wordKey: string, text: string, language?: string): void;
}

/**
 * Pronounce a saved word with the background's text-to-speech (TTS_SPEAK): the user's saved voice
 * and speed are used, exactly as for Listen elsewhere. It is "speaking" from the press until the
 * background reports the end (TTS_EVENT); errors go to `onError` (a live region). One word at a time.
 */
export function usePronounce(onError: (message: string) => void): Pronounce {
  const [speaking, setSpeaking] = useState<string | null>(null);
  const active = useRef<{ requestId: string; wordKey: string } | null>(null);

  const stop = useCallback(() => {
    const current = active.current;
    active.current = null;
    setSpeaking(null);
    if (current !== null) void api.stopSpeaking(current.requestId);
  }, []);

  useEffect(() => {
    const onMessage = (message: unknown): undefined => {
      const event = ttsEventMessageSchema.safeParse(message);
      if (!event.success || event.data.requestId !== active.current?.requestId) return undefined;
      active.current = null;
      setSpeaking(null);
      if (event.data.state === 'error') onError(t('speechPlaybackError'));
      return undefined;
    };
    browser.runtime.onMessage.addListener(onMessage);
    return () => {
      browser.runtime.onMessage.removeListener(onMessage);
      stop();
    };
  }, [stop, onError]);

  const toggle = useCallback(
    (wordKey: string, text: string, language?: string) => {
      if (active.current !== null) {
        const same = active.current.wordKey === wordKey;
        stop();
        if (same) return;
      }
      const requestId = crypto.randomUUID();
      active.current = { requestId, wordKey };
      setSpeaking(wordKey);
      void (async () => {
        const settings = await api.getPublicSettings();
        const rate = settings.ok ? settings.data.ttsRate : 1;
        const lang =
          language !== undefined && LANGUAGE_TAG.test(language) ? { lang: language } : {};
        const result = await api.speak({ requestId, text, rate, ...lang });
        if (active.current?.requestId !== requestId) {
          // Stopped or replaced while waiting: silence audio that started anyway.
          if (result.ok) void api.stopSpeaking(requestId);
          return;
        }
        if (!result.ok) {
          active.current = null;
          setSpeaking(null);
          onError(result.error.message);
        }
      })();
    },
    [stop, onError],
  );

  return { speaking, toggle };
}
