import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LANGUAGES,
  TARGET_LANGS,
  DEFAULT_SOURCE_LANG,
  MYMEMORY_CHUNK_CHARS,
  languageName,
  languageBcp47,
  isTargetLang,
  splitSentences,
  chunkForTranslation,
  parseTranscript,
  parseTranslateResponse,
  myMemoryUrl,
} from '../public/engine/translate.js';
import { translatorAgent, translateText, translateToLangs, buildLiveInterpretation } from '../public/engine/translator.js';

test('the language table covers the eight listener languages with MyMemory codes and BCP-47 names', () => {
  assert.deepEqual(TARGET_LANGS, ['es', 'fr', 'pt', 'de', 'yo', 'ha', 'ar', 'hi']);
  for (const code of TARGET_LANGS) {
    const lang = LANGUAGES[code];
    assert.ok(lang, `${code} is defined`);
    assert.ok(lang.code, `${code} has a MyMemory code`);
    assert.ok(lang.bcp47, `${code} has a BCP-47 name`);
  }
  assert.equal(languageName('es'), 'Spanish');
  assert.equal(languageBcp47('fr'), 'fr-FR');
  assert.ok(isTargetLang('ar'));
  assert.ok(!isTargetLang('en'));
  assert.equal(DEFAULT_SOURCE_LANG, 'en');
});

test('splitSentences splits on terminators and collapses whitespace', () => {
  const sentences = splitSentences('One. Two! Three? Four\nFive.');
  assert.deepEqual(sentences.map((s) => s.text), ['One.', 'Two!', 'Three?', 'Four Five.']);
  assert.deepEqual(splitSentences('No terminators here').map((s) => s.text), ['No terminators here']);
  assert.deepEqual(splitSentences(''), []);
});

test('chunkForTranslation never splits a word and respects the chunk size', () => {
  const chunks = chunkForTranslation('word '.repeat(100), MYMEMORY_CHUNK_CHARS);
  assert.ok(chunks.length >= 2, 'a long text is split into multiple chunks');
  for (const chunk of chunks) {
    assert.ok(chunk.trim().length <= MYMEMORY_CHUNK_CHARS, 'chunk is within the limit');
    assert.ok(chunk.trim().length > 0);
  }
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), 'word '.repeat(100).trim(), 'nothing is lost');
  assert.equal(chunkForTranslation('hello world', 450).length, 1);
});

test('parseTranscript handles the Deepgram full shape (results.channels.alternatives)', () => {
  const data = {
    results: {
      channels: [
        {
          alternatives: [
            {
              transcript: 'Hello there, welcome back.',
              segments: [{ start: 0, end: 2.5, text: 'Hello there, welcome back.' }],
              words: [
                { word: 'Hello', start: 0, end: 0.5 },
                { word: 'there', start: 0.5, end: 1.0 },
              ],
            },
          ],
        },
      ],
    },
  };
  const parsed = parseTranscript(data);
  assert.equal(parsed.transcript, 'Hello there, welcome back.');
  assert.equal(parsed.segments.length, 1);
  assert.equal(parsed.segments[0].text, 'Hello there, welcome back.');
  assert.equal(parsed.words.length, 2);
  assert.equal(parsed.words[1].word, 'there');
  assert.equal(parsed.words[1].end, 1.0);
});

test('parseTranscript handles the flat shapes (transcript / segments / words)', () => {
  const flat = parseTranscript({
    transcript: 'one two',
    segments: [{ start: 0, end: 1, text: 'one two' }],
    words: [{ word: 'one', start: 0, end: 0.5 }],
  });
  assert.equal(flat.transcript, 'one two');
  assert.equal(flat.segments[0].text, 'one two');
  assert.equal(flat.words[0].word, 'one');

  // segments without a flat transcript: the transcript is rebuilt from them
  const rebuilt = parseTranscript({ segments: [{ start: 0, end: 1, text: 'Good' }, { start: 1, end: 2, text: 'morning' }] });
  assert.equal(rebuilt.transcript, 'Good morning');
});

test('parseTranscript never invents a transcript from empty input', () => {
  assert.equal(parseTranscript(null).transcript, '');
  assert.equal(parseTranscript({ results: {} }).transcript, '');
  assert.equal(parseTranscript({ results: { channels: [] } }).transcript, '');
});

test('parseTranslateResponse maps a clean MyMemory response and never fabricates', () => {
  const ok = parseTranslateResponse({ responseStatus: 200, responseData: { translatedText: 'Hola mundo', targetLanguage: 'ES' } });
  assert.equal(ok.ok, true);
  assert.equal(ok.text, 'Hola mundo');

  // MyMemory warning strings are not translations.
  const warned = parseTranslateResponse({ responseStatus: 200, responseData: { translatedText: 'MYMEMORY WARNING: QUERY LENGTH LIMIT EXCEEDED' } });
  assert.equal(warned.ok, false);
  assert.equal(warned.text, '');

  const blocked = parseTranslateResponse({ responseStatus: 403 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.text, '');

  assert.equal(parseTranslateResponse({ responseStatus: 429 }).ok, false);
  assert.equal(parseTranslateResponse({ responseStatus: 500 }).ok, false);
  assert.equal(parseTranslateResponse({ responseStatus: 200, responseData: {} }).ok, false);
  assert.equal(parseTranslateResponse(null).ok, false);
});

test('myMemoryUrl builds the public request URL without leaking any key', () => {
  const url = myMemoryUrl('Hello world', 'en', 'es');
  assert.ok(url.startsWith('https://api.mymemory.translated.net/get?'));
  assert.ok(url.includes('q='));
  assert.ok(url.includes('langpair=en|es'));
  assert.ok(!/apikey|key|token/i.test(url));
});

test('translateText chunks long input, calls the fetch function, and concatenates results', async () => {
  const text = 'Sentence number one. '.repeat(30);
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(String(url));
    return { ok: true, status: 200, json: async () => ({ responseStatus: 200, responseData: { translatedText: 'TRANSLATED' } }) };
  };
  const result = await translateText(text, 'es', 'en', fetchFn);
  assert.equal(result.ok, true);
  assert.ok(calls.length >= 2, 'a long text is split into multiple MyMemory calls');
  assert.equal(result.text, 'TRANSLATED '.repeat(calls.length).trim());
  assert.equal(result.source, 'live');
});

test('translateText falls back honestly when the fetch throws', async () => {
  const result = await translateText('Hello world', 'es', 'en', async () => { throw new Error('network down'); });
  assert.equal(result.ok, false);
  assert.equal(result.text, '');
  assert.equal(result.source, 'fallback');
  assert.ok(result.label.includes('MyMemory'));
});

test('translateToLangs translates into every requested language and labels per-language failures', async () => {
  const fetchFn = async (url) => {
    const isYo = String(url).includes('langpair=en|yo');
    return {
      ok: true,
      status: 200,
      json: async () => (isYo ? { responseStatus: 200, responseData: { translatedText: 'Kíì' } } : { responseStatus: 200, responseData: { translatedText: 'Hola' } }),
    };
  };
  const results = await translateToLangs('Hello world', ['es', 'yo'], 'en', fetchFn);
  assert.equal(results.translations.length, 2);
  const es = results.translations.find((r) => r.lang === 'es');
  const yo = results.translations.find((r) => r.lang === 'yo');
  assert.equal(es.text, 'Hola');
  assert.equal(yo.text, 'Kíì');
  assert.equal(es.status, 'live');
  assert.equal(results.source, 'live');
});

test('translatorAgent labels every trace with the stage and never invents a transcript offline', async () => {
  const traces = [];
  const result = await translatorAgent({
    runId: 't1',
    gateways: { deepgram: { live: false, reason: 'gateway offline in test' } },
    audio: new Blob(['audio'], { type: 'audio/webm' }),
    targetLangs: ['es'],
    onTrace: (t) => traces.push(t),
    fetchFn: async () => { throw new Error('unreachable'); },
    delayMs: 0,
  });
  assert.equal(result.transcript, '');
  assert.equal(result.source, 'fallback');
  assert.equal(traces.length, 1, 'the offline transcribe step leaves exactly one fallback trace');
  assert.equal(traces[0].status, 'fallback');
  assert.equal(traces[0].stage, 'THE TRANSLATOR');
  assert.equal(traces[0].agent, 'Translator');
});

test('buildLiveInterpretation merges chunk transcripts into labelled sentences', () => {
  const interpretation = buildLiveInterpretation([
    { chunkIndex: 0, transcript: 'First part. ' },
    { chunkIndex: 1, transcript: 'Second part.' },
  ], 4000);
  assert.equal(interpretation.mode, 'chunked');
  assert.equal(interpretation.sentences.length, 2);
  assert.equal(interpretation.sentences[0].text, 'First part.');
  assert.equal(interpretation.sentences[1].text, 'Second part.');
  assert.ok(interpretation.latencyLabel.includes('chunked'));
  assert.ok(interpretation.sentences[0].latencyLabel.includes('4s'));
});
