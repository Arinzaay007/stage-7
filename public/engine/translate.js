// THE TRANSLATOR engine — pure, testable parsing and helpers.
//
// The translator is STAGE 7's headline superpower: one finished recording
// becomes a transcript, then a translation in the listener's language, then
// speech back in that language. Everything in this module is deterministic
// parsing and splitting — the network calls happen in the server, and every
// result is labelled live or fallback. Nothing here ever invents a transcript
// or a translation.

// The eight listener languages, plus the source language the demo uses.
// `code` is the MyMemory pair code; `bcp47` is what the browser speech
// engine wants; `name` is what the UI shows.
export const LANGUAGES = {
  es: { code: 'es', bcp47: 'es-ES', name: 'Spanish' },
  fr: { code: 'fr', bcp47: 'fr-FR', name: 'French' },
  pt: { code: 'pt', bcp47: 'pt-BR', name: 'Portuguese' },
  de: { code: 'de', bcp47: 'de-DE', name: 'German' },
  yo: { code: 'yo', bcp47: 'yo-NG', name: 'Yoruba' },
  ha: { code: 'ha', bcp47: 'ha-NG', name: 'Hausa' },
  ar: { code: 'ar', bcp47: 'ar-SA', name: 'Arabic' },
  hi: { code: 'hi', bcp47: 'hi-IN', name: 'Hindi' },
};

export const TARGET_LANGS = Object.keys(LANGUAGES);
export const DEFAULT_SOURCE_LANG = 'en';

// MyMemory free tier caps a single anonymous request at 500 characters.
// Chunk on word boundaries so no word is ever split mid-word.
export const MYMEMORY_CHUNK_CHARS = 450;

export function languageName(code) {
  return LANGUAGES[code]?.name || code;
}

export function languageBcp47(code) {
  return LANGUAGES[code]?.bcp47 || code;
}

export function isTargetLang(code) {
  return Boolean(LANGUAGES[code]);
}

/**
 * Split a finished transcript into sentence-sized chunks for live mode.
 * Deterministic: splits on sentence-ending punctuation followed by a space
 * or end-of-text. A run of text with no punctuation becomes one chunk.
 * Returns array of { text } in order.
 */
export function splitSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  return parts.map((text) => ({ text }));
}

/**
 * Chunk text for the translation API, on word boundaries, under the char cap.
 * Returns array of strings. Never splits a word.
 */
export function chunkForTranslation(text, maxChars = MYMEMORY_CHUNK_CHARS) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const words = clean.split(' ');
  const chunks = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      chunks.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Parse a Deepgram transcription response into a normalized shape.
 * Handles the shapes the gateway may return:
 *   { transcript: "..." }
 *   { segments: [{ start, end, text }] }
 *   { words: [{ word, start, end }] }
 *   { results: { channels: [{ alternatives: [{ transcript, words }] }] } }
 * Returns { transcript, segments, words } — segments carry start/end/text,
 * words carry start/end/word. Timestamps are preserved, never invented.
 */
export function parseTranscript(data) {
  const out = { transcript: '', segments: [], words: [] };
  if (!data || typeof data !== 'object') return out;

  // Deepgram full shape.
  const channels = data.results?.channels;
  if (Array.isArray(channels) && channels.length) {
    const alt = channels[0]?.alternatives?.[0];
    if (alt) {
      if (typeof alt.transcript === 'string') out.transcript = alt.transcript;
      if (Array.isArray(alt.words)) {
        out.words = alt.words.map((w) => ({
          word: w.word ?? '',
          start: w.start ?? 0,
          end: w.end ?? 0,
        }));
      }
      if (Array.isArray(alt.segments)) {
        out.segments = alt.segments.map((s) => ({
          start: s.start ?? 0,
          end: s.end ?? 0,
          text: s.text ?? '',
        }));
      }
    }
  }

  // Flat shapes.
  if (!out.transcript && typeof data.transcript === 'string') out.transcript = data.transcript;
  if (!out.segments.length && Array.isArray(data.segments)) {
    out.segments = data.segments.map((s) => ({
      start: s.start ?? 0,
      end: s.end ?? 0,
      text: s.text ?? '',
    }));
  }
  if (!out.words.length && Array.isArray(data.words)) {
    out.words = data.words.map((w) => ({
      word: w.word ?? '',
      start: w.start ?? 0,
      end: w.end ?? 0,
    }));
  }

  // Rebuild transcript from segments if the flat transcript was missing.
  if (!out.transcript && out.segments.length) {
    out.transcript = out.segments.map((s) => s.text).join(' ').trim();
  }
  return out;
}

/**
 * Parse a MyMemory translation response.
 * Shape: { responseStatus: 200, responseData: { translatedText: "..." } }
 * Errors: responseStatus 403 (quota), 429 (rate limit), 500, or a missing
 * translatedText, or a translatedText that is a MyMemory warning string.
 * Returns { ok, text, status, label } — status is the HTTP-ish status code
 * or 'missing'; label is a human-readable reason. Never returns fabricated
 * text: if the response is not a clean translation, ok is false.
 */
export function parseTranslateResponse(data) {
  if (!data || typeof data !== 'object') {
    return { ok: false, text: '', status: 'missing', label: 'empty translation response' };
  }
  const status = data.responseStatus ?? data.status ?? 'missing';
  const text = data.responseData?.translatedText ?? data.translatedText ?? '';

  if (status !== 200 || !text) {
    const reason =
      status === 403 ? 'translation quota reached'
        : status === 429 ? 'translation rate limit reached'
        : status === 500 ? 'translation service error'
        : `translation response missing (status ${status})`;
    return { ok: false, text: '', status, label: reason };
  }
  // MyMemory returns a warning string in translatedText when a request is
  // malformed or over the anonymous limit — that is not a translation.
  if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|DAILY LIMIT/i.test(text)) {
    return { ok: false, text: '', status, label: 'translation service warning — no translation returned' };
  }
  return { ok: true, text, status, label: 'translated' };
}

/**
 * Build the MyMemory request URL for one text/language pair.
 * Public, keyless endpoint — no credentials ever leave the Sprite.
 */
export function myMemoryUrl(text, sourceLang, targetLang) {
  const q = encodeURIComponent(String(text || '').slice(0, 500));
  return `https://api.mymemory.translated.net/get?q=${q}&langpair=${sourceLang}|${targetLang}`;
}
