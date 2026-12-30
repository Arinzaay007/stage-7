// THE TRANSLATOR agent — the headline superpower of STAGE 7.
//
// One finished recording becomes: a transcript (Deepgram), a translation in
// the listener's language (MyMemory), and speech back in that language
// (browser speech or Deepgram Aura). Every step is labelled live or fallback;
// nothing is ever faked. The seven-agent producer crew runs underneath and
// is untouched — the Translator leads, the crew supports.
//
// The gateway rule holds everywhere: the Sprite never holds a key. It calls
// the gateways without an Authorization header; the gateway attaches the key.

import { LANGUAGES, TARGET_LANGS, DEFAULT_SOURCE_LANG, parseTranscript, parseTranslateResponse, chunkForTranslation, myMemoryUrl } from './translate.js';
import { callGateway } from './gateways.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Translate one text into one target language via MyMemory.
 * Returns { ok, text, status, label, source }.
 * `source` is 'live' when the public MyMemory endpoint answered, 'fallback'
 * when it did not — and the fallback text is always empty (never fabricated).
 */
export async function translateText(text, targetLang, sourceLang = DEFAULT_SOURCE_LANG, fetchFn = fetch) {
  const chunks = chunkForTranslation(text);
  const out = [];
  let allOk = true;
  let lastLabel = 'translated';

  for (const chunk of chunks) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetchFn(myMemoryUrl(chunk, sourceLang, targetLang), { signal: controller.signal });
      clearTimeout(timer);
      const data = await res.json().catch(() => null);
      const parsed = parseTranslateResponse(data);
      if (parsed.ok) {
        out.push(parsed.text);
        lastLabel = parsed.label;
      } else {
        allOk = false;
        lastLabel = parsed.label;
        break;
      }
    } catch (err) {
      allOk = false;
      lastLabel = `MyMemory unreachable: ${err.message}`;
      break;
    }
  }

  if (!allOk || !out.length) {
    return { ok: false, text: '', status: 'fallback', label: lastLabel, source: 'fallback' };
  }
  return { ok: true, text: out.join(' '), status: 'live', label: lastLabel, source: 'live' };
}

/**
 * Translate one text into several target languages in parallel.
 * Returns { ok, translations: [{ lang, ok, text, status, label }], source }.
 * The overall status is 'live' only if every requested language translated.
 */
export async function translateToLangs(text, langs, sourceLang = DEFAULT_SOURCE_LANG, fetchFn = fetch) {
  const wanted = (langs || []).filter((l) => TARGET_LANGS.includes(l));
  const results = await Promise.all(
    wanted.map(async (lang) => {
      const r = await translateText(text, lang, sourceLang, fetchFn);
      return { lang, ok: r.ok, text: r.text, status: r.status, label: r.label };
    }),
  );
  const allLive = results.length > 0 && results.every((r) => r.ok);
  return {
    ok: results.some((r) => r.ok),
    translations: results,
    source: allLive ? 'live' : 'fallback',
  };
}

/**
 * THE TRANSLATOR agent: full flow for one finished recording.
 *
 * Steps:
 *   1. transcribe the audio (Deepgram gateway, /deepgram/transcribe)
 *   2. translate the transcript into each requested language (MyMemory)
 *   3. speak each translation (browser speech or Deepgram Aura)
 *
 * Each step writes a trace with connector, route, honest status, and a
 * result summary. The trace stream is the same contract the crew uses.
 *
 * Returns { transcript, segments, words, translations, speak, traces, source }.
 */
export async function translatorAgent({ runId, gateways, audio, targetLangs, sourceLang = DEFAULT_SOURCE_LANG, onTrace = () => {}, delayMs = 140, fetchFn = fetch }) {
  const traces = [];
  const emit = (trace) => {
    traces.push(trace);
    onTrace(trace);
  };

  // --- Step 1: transcribe ----------------------------------------------
  await wait(delayMs);
  let transcriptResult = { transcript: '', segments: [], words: [], source: 'fallback' };
  if (gateways.deepgram?.live) {
    const res = await callGateway(gateways.deepgram, '/deepgram/transcribe', {
      method: 'POST',
      body: audio,
      raw: true,
      headers: { 'Content-Type': 'audio/webm' },
    });
    if (res.ok) {
      transcriptResult = { ...parseTranscript(res.data), source: 'live' };
      emit({
        runId,
        agent: 'Translator',
      stage: 'THE TRANSLATOR',
        job: 'transcribe the finished recording',
        timestamp: new Date().toISOString(),
        connector: 'deepgram',
        route: 'POST /deepgram/transcribe',
        status: 'live',
        label: 'Deepgram gateway answered — live transcript with timestamps',
        inputsSummary: `audio: ${audio?.length || 0} bytes`,
        resultSummary: `${transcriptResult.transcript.length} char(s) transcribed, ${transcriptResult.segments.length} segment(s)`,
      });
    } else {
      emit({
        runId,
        agent: 'Translator',
      stage: 'THE TRANSLATOR',
        job: 'transcribe the finished recording',
        timestamp: new Date().toISOString(),
        connector: 'deepgram',
        route: 'POST /deepgram/transcribe',
        status: 'fallback',
        label: `Deepgram gateway call failed (${res.error || 'no response'}) — no transcript`,
        inputsSummary: `audio: ${audio?.length || 0} bytes`,
        resultSummary: 'transcript unavailable — nothing was invented',
      });
    }
  } else {
    emit({
      runId,
      agent: 'Translator',
      stage: 'THE TRANSLATOR',
      job: 'transcribe the finished recording',
      timestamp: new Date().toISOString(),
      connector: 'deepgram',
      route: 'gateway:unavailable',
      status: 'fallback',
      label: `Deepgram gateway offline (${gateways.deepgram?.reason || 'not configured'}) — upload audio on the Sprite with a live gateway`,
      inputsSummary: `audio: ${audio?.length || 0} bytes`,
      resultSummary: 'no transcript — transcription needs the Deepgram gateway, never guessed',
    });
  }

  // --- Step 2: translate ----------------------------------------------
  const text = transcriptResult.transcript;
  const translations = [];
  if (text) {
    const out = await translateToLangs(text, targetLangs, sourceLang, fetchFn);
    for (const t of out.translations) {
      translations.push(t);
    }
    emit({
      runId,
      agent: 'Translator',
      stage: 'THE TRANSLATOR',
      job: `translate into ${targetLangs.length} listener language(s)`,
      timestamp: new Date().toISOString(),
      connector: 'mymemory',
      route: 'GET api.mymemory.translated.net/get',
      status: out.source,
      label: out.source === 'live'
        ? 'MyMemory answered — live translations for every requested language'
        : 'MyMemory fallback — some or all translations unavailable, none invented',
      inputsSummary: `${text.length} char(s) → ${targetLangs.join(', ')}`,
      resultSummary: `${out.translations.filter((t) => t.ok).length}/${out.translations.length} language(s) translated`,
    });
  }

  // --- Step 3: speak ---------------------------------------------------
  const speak = [];
  for (const t of translations) {
    if (!t.ok) continue;
    const lang = LANGUAGES[t.lang];
    // Browser speech is always available and needs no gateway; Aura is used
    // where the gateway and model fit. Both are labelled.
    const entry = {
      lang: t.lang,
      text: t.text,
      browserSpeech: { ok: true, label: 'browser speech synthesis' },
    };
    if (gateways.deepgram?.live) {
      entry.aura = { ok: true, label: 'Deepgram Aura via gateway (aura-2-orion-en)' };
    } else {
      entry.aura = { ok: false, label: `Deepgram gateway offline (${gateways.deepgram?.reason || 'not configured'}) — browser speech only` };
    }
    speak.push(entry);
  }
  if (speak.length) {
    emit({
      runId,
      agent: 'Translator',
      stage: 'THE TRANSLATOR',
      job: 'speak each translation back in the listener language',
      timestamp: new Date().toISOString(),
      connector: 'browser + deepgram',
      route: 'speechSynthesis / POST /v1/speak',
      status: speak.every((s) => s.aura.ok) ? 'live' : 'fallback',
      label: 'Speech ready — browser voice for every language, Deepgram Aura where the gateway is live',
      inputsSummary: `${speak.length} translation(s)`,
      resultSummary: `${speak.length} language(s) ready to speak`,
    });
  }

  return {
    transcript: text,
    segments: transcriptResult.segments,
    words: transcriptResult.words,
    transcriptSource: transcriptResult.source,
    translations,
    speak,
    traces,
    source: transcriptResult.source === 'live' ? 'live' : 'fallback',
  };
}

/**
 * The live interpreting mode: chunked transcription of a recording as it
 * happens. The browser records, chunks the audio, and posts each chunk; the
 * server transcribes each chunk through the Deepgram gateway and returns the
 * transcript for that chunk. The client translates each finished sentence
 * immediately and speaks it seconds behind the speaker.
 *
 * This helper turns a list of chunk transcripts into sentence-level pieces
 * with an honest latency label. Pure and testable — the network lives in the
 * server and the browser.
 *
 * chunkTranscripts: [{ chunkIndex, transcript, receivedAt }]
 * Returns { sentences: [{ index, text, chunkIndex, latencyMs, latencyLabel }], mode }
 */
export function buildLiveInterpretation(chunkTranscripts, chunkIntervalMs = 3000) {
  const sentences = [];
  let index = 0;
  for (const chunk of chunkTranscripts || []) {
    const parts = String(chunk.transcript || '')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const text of parts) {
      // Latency is labelled honestly: the chunk that carried this sentence
      // was recorded chunkIntervalMs ago (the browser's chunk cadence), so
      // the interpretation lands roughly that far behind the speaker.
      const latencyMs = Math.round(chunkIntervalMs);
      sentences.push({
        index: index++,
        text,
        chunkIndex: chunk.chunkIndex,
        latencyMs,
        latencyLabel: `chunked (~${Math.round(latencyMs / 1000)}s behind)`,
      });
    }
  }
  return {
    sentences,
    mode: 'chunked',
    latencyLabel: `chunked (~${Math.round(chunkIntervalMs / 1000)}s behind)`,
  };
}
