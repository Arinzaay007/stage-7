// STAGE 7 studio UI.
//
// Same engine everywhere: when the studio is served by the Sprite server,
// runs stream over SSE and memory lives on disk; in the static preview the
// engine runs in the browser and memory lives in localStorage. The UI labels
// the difference honestly instead of pretending.

import { runSwarm, seedScorecard } from './engine/swarm.js';
import { discoverGateways } from './engine/gateways.js';
import { parseCreatorInput, parseCreatorCsv } from './engine/parser.js';
import { gradePrediction, summarizeScorecard, OUTCOME_LABELS } from './engine/grader.js';
import { createBrowserStore } from './engine/browserStore.js';
import { formatViews } from './engine/text.js';
import { TARGET_LANGS, languageBcp47, languageName, splitSentences } from './engine/translate.js';

const $ = (id) => document.getElementById(id);

const state = {
  mode: 'local', // 'server' | 'local'
  gateways: null,
  scorecard: null,
  summary: null,
  run: null,
  activeMode: 'preset',
  // THE TRANSLATOR
  translator: {
    audioBlob: null,
    audioName: null,
    transcript: null,
    translations: [],
    selectedLangs: ['es', 'fr'],
  },
  live: {
    active: false,
    recorder: null,
    chunks: [],
    stream: null,
  },
};

let localStore = null;

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  state.gateways = await discoverGateways({});
  try {
    const res = await fetch('/api/health');
    if (res.ok) {
      const health = await res.json();
      state.mode = 'server';
      state.gateways = health.gateways;
      $('run-meta').textContent = 'studio · Fly.io Sprite · memory on disk';
      renderConnectorBadges(health.gateways);
      await loadScorecardServer();
    } else {
      throw new Error('no server');
    }
  } catch {
    state.mode = 'local';
    $('run-meta').textContent = 'studio · static preview · memory in this browser';
    renderConnectorBadges(state.gateways);
    localStore = createBrowserStore({ initialScorecard: seedScorecard() });
    state.scorecard = localStore.getScorecard();
    state.summary = summarizeScorecard(state.scorecard);
    $('scorecard-memory-note').textContent =
      'Static preview: memory lives in this browser. On the Sprite it lives on disk and survives restarts.';
    renderScorecard();
  }
  wireUp();
}

function renderConnectorBadges(statuses) {
  const names = { tavily: 'Tavily', pinecone: 'Pinecone', box: 'Box', deepgram: 'Deepgram' };
  $('connector-badges').innerHTML = Object.entries(names).map(([key, name]) => {
    const s = statuses?.[key];
    const live = s?.live;
    return `<span class="connector-badge ${live ? 'is-live' : 'is-off'}" title="${escapeHtml(s?.reason || '')}">${name}: ${live ? 'live' : 'offline'}</span>`;
  }).join('');
}

async function loadScorecardServer() {
  const res = await fetch('/api/scorecard');
  const data = await res.json();
  state.scorecard = data.scorecard;
  state.summary = data.summary;
  renderScorecard();
}

/* ------------------------------------------------------------------ */
/* wiring                                                              */
/* ------------------------------------------------------------------ */

function wireUp() {
  $('btn-preset').addEventListener('click', () => {
    switchMode('preset');
    $('studio').scrollIntoView({ behavior: 'smooth' });
  });
  $('btn-live').addEventListener('click', () => {
    switchMode('live');
    $('studio').scrollIntoView({ behavior: 'smooth' });
  });
  $('btn-translator').addEventListener('click', () => {
    $('translator').scrollIntoView({ behavior: 'smooth' });
  });

  // Studio tabs carry data-mode; translator mode tabs carry data-tmode and
  // are wired separately in wireTranslator() — binding both to switchMode()
  // would call switchMode(undefined) on the translator tabs and hide the
  // live panel instead of showing it.
  document.querySelectorAll('[data-mode]').forEach((tab) => {
    tab.addEventListener('click', () => switchMode(tab.dataset.mode));
  });

  $('btn-run-preset').addEventListener('click', () => runPreset());
  $('btn-run-live').addEventListener('click', () => runLive());

  $('live-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    $('live-input').value = text;
    const parsed = file.name.toLowerCase().endsWith('.csv') ? parseCreatorCsv(text) : parseCreatorInput(text);
    if (!$('live-niche').value && parsed.niche) $('live-niche').value = parsed.niche;
    showParsed(text, parsed);
  });

  wireTranslator();
}

/* ------------------------------------------------------------------ */
/* THE TRANSLATOR wiring                                               */
/* ------------------------------------------------------------------ */

function wireTranslator() {
  // Translator mode tabs.
  document.querySelectorAll('[data-tmode]').forEach((tab) => {
    tab.addEventListener('click', () => switchTMode(tab.dataset.tmode));
  });

  // Language picker.
  $('translator-langs').innerHTML = TARGET_LANGS.map((code) => `
    <label class="lang-chip">
      <input type="checkbox" value="${code}" ${state.translator.selectedLangs.includes(code) ? 'checked' : ''} />
      ${languageName(code)}
    </label>`).join('');
  $('translator-langs').querySelectorAll('input').forEach((cb) => {
    cb.addEventListener('change', () => {
      const checked = [...$('translator-langs').querySelectorAll('input:checked')].map((i) => i.value);
      state.translator.selectedLangs = checked;
      $('btn-translator-run').disabled = !state.translator.audioBlob || checked.length === 0;
    });
  });

  // File upload.
  $('translator-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.translator.audioBlob = file;
    state.translator.audioName = file.name;
    setTranslatorStatus(`Loaded “${file.name}” (${(file.size / 1024).toFixed(0)} KB). Press the button to transcribe, translate, and speak.`, 'ok');
    $('btn-translator-run').disabled = state.translator.selectedLangs.length === 0;
  });

  // Browser recording.
  $('btn-translator-record').addEventListener('click', () => recordForTranslator());

  // Run the flow.
  $('btn-translator-run').addEventListener('click', () => runTranslatorFlow());

  // Box library + archive.
  $('btn-translator-save-library').addEventListener('click', () => saveTranslatorLibrary());
  $('btn-translator-save-archive').addEventListener('click', () => saveTranslatorArchive());
  $('btn-translator-archive-search').addEventListener('click', () => searchTranslatorArchive());

  // Live interpreting.
  $('btn-translator-live-start').addEventListener('click', () => startLiveInterpreting());
  $('btn-translator-live-stop').addEventListener('click', () => stopLiveInterpreting());
}

function switchTMode(mode) {
  document.querySelectorAll('[data-tmode]').forEach((t) => {
    const active = t.dataset.tmode === mode;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  $('translator-upload-panel').classList.toggle('hidden', mode !== 'upload');
  $('translator-live-panel').classList.toggle('hidden', mode !== 'live');
  // Clear the status of the panel we just left so stale messages never linger.
  if (mode === 'live') setTranslatorStatus('');
  if (mode === 'upload') setLiveStatus('');
}

function setTranslatorStatus(html, kind = '') {
  const el = $('translator-status');
  el.innerHTML = html;
  el.className = 'parsed-preview' + (kind === 'err' ? ' err' : kind === 'warn' ? ' warn' : '');
}

// Live-mode feedback goes to the visible live panel, not the upload panel's
// status element (which is hidden while live mode is active).
function setLiveStatus(html, kind = '') {
  const el = $('translator-live-status');
  el.innerHTML = html;
  el.className = 'parsed-preview' + (kind === 'err' ? ' err' : kind === 'warn' ? ' warn' : '');
}

async function recordForTranslator() { if ($('btn-translator-record')?.textContent.includes('Stop recording')) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    setTranslatorStatus('Browser recording is not available in this browser — upload an audio file instead.', 'err');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (!chunks.length) { setTranslatorStatus('Recording produced no audio.', 'err'); return; }
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      state.translator.audioBlob = blob;
      state.translator.audioName = 'browser-recording.webm';
      setTranslatorStatus(`Recorded “${state.translator.audioName}” (${(blob.size / 1024).toFixed(0)} KB). Press the button to transcribe, translate, and speak.`, 'ok');
      $('btn-translator-run').disabled = state.translator.selectedLangs.length === 0;
    };
    recorder.start();
    $('btn-translator-record').textContent = '⏹ Stop recording';
    setTranslatorStatus('<span class="recording-dot"></span>Recording… click the button again to stop.', 'warn');
    const stop = () => { recorder.stop(); $('btn-translator-record').textContent = '🎙 Record in browser'; $('btn-translator-record').onclick = null; };
    $('btn-translator-record').onclick = stop;
    setTimeout(stop, 60_000); // safety cap
  } catch (err) {
    setTranslatorStatus(`Could not access the microphone: ${escapeHtml(err.message)}`, 'err');
  }
}

async function runTranslatorFlow() {
  const { audioBlob, selectedLangs } = state.translator;
  if (!audioBlob) return;
  if (state.mode !== 'server') {
    setTranslatorStatus('THE TRANSLATOR needs the Sprite server (transcribe + translate run there). Open it on the live Sprite.', 'err');
    return;
  }

  $('btn-translator-run').disabled = true;
  setTranslatorStatus('Transcribing through the Deepgram gateway…', 'warn');

  // 1. Transcribe.
  let transcript;
  try {
    const res = await fetch('/api/transcribe', { method: 'POST', body: audioBlob });
    const data = await res.json();
    if (!data.ok) {
      setTranslatorStatus(`<strong>Transcriber:</strong> ${escapeHtml(data.label || 'transcription failed')}`, 'err');
      $('btn-translator-run').disabled = false;
      return;
    }
    transcript = data;
    state.translator.transcript = transcript;
    renderTranslatorTranscript(transcript);
    setTranslatorStatus(
      `<strong>Transcriber:</strong> <span class="badge badge-live">live</span> ${transcript.transcript.length} char(s), ${transcript.segments.length} segment(s)`,
      'ok',
    );
  } catch (err) {
    setTranslatorStatus(`Transcriber request failed: ${escapeHtml(err.message)}`, 'err');
    $('btn-translator-run').disabled = false;
    return;
  }

  // 2. Translate.
  setTranslatorStatus('Translating into the selected languages…', 'warn');
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: transcript.transcript, targetLangs: selectedLangs, sourceLang: 'en' }),
  });
  const tdata = await res.json();
  state.translator.translations = tdata.translations || [];
  renderTranslatorTranslations(tdata);
  setTranslatorStatus(
    `<strong>Translator:</strong> ${tdata.source === 'live' ? '<span class="badge badge-live">live</span>' : '<span class="badge badge-fallback">fallback</span>'} ${tdata.label}`,
    tdata.source === 'live' ? 'ok' : 'warn',
  );

  $('btn-translator-run').disabled = false;
}

function renderTranslatorTranscript(t) {
  const el = $('translator-transcript');
  if (!t.transcript) {
    el.innerHTML = '<span class="empty">No transcript.</span>';
    return;
  }
  const segments = (t.segments || []).map((s) => `<div><span class="ts">${formatTs(s.start)}</span>${escapeHtml(s.text)}</div>`).join('');
  el.innerHTML = segments || `<div>${escapeHtml(t.transcript)}</div>`;
}

function formatTs(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function renderTranslatorTranslations(data) {
  const el = $('translator-translations');
  const cards = (data.translations || []).map((t) => `
    <div class="translation-card">
      <div class="tc-head">
        <span class="tc-lang">${languageName(t.lang)} (${t.lang})</span>
        ${t.ok ? '<span class="badge badge-live">live</span>' : '<span class="badge badge-fallback">fallback</span>'}
        <button class="btn btn-ghost" data-speak="${t.lang}">🔊 Speak</button>
      </div>
      <div class="tc-text">${t.ok ? escapeHtml(t.text) : '<span class="muted">No translation — ' + escapeHtml(t.label || 'unavailable') + '</span>'}</div>
    </div>`).join('');
  el.innerHTML = cards || '<p class="muted">No translations yet.</p>';
  el.querySelectorAll('[data-speak]').forEach((btn) => {
    btn.addEventListener('click', () => speakTranslation(btn.dataset.speak));
  });
}

function speakTranslation(lang) {
  const t = state.translator.translations.find((x) => x.lang === lang);
  if (!t || !t.ok || !t.text) return;
  // Browser speech with the correct language — always available, no gateway.
  try {
    const u = new SpeechSynthesisUtterance(t.text);
    u.lang = languageBcp47(lang);
    u.rate = 1.0;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* voice is a bonus */ }
}

async function saveTranslatorLibrary() {
  const { transcript, translations } = state.translator;
  if (!transcript) { setTranslatorStatus('Nothing to save yet — transcribe first.', 'warn'); return; }
  const files = [
    { name: `transcript-${Date.now().toString(36)}.txt`, content: transcript.transcript },
    ...translations.filter((t) => t.ok).map((t) => ({
      name: `transcript-${Date.now().toString(36)}-${t.lang}.txt`,
      content: t.text,
    })),
  ];
  const res = await fetch('/api/library', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files }),
  });
  const data = await res.json();
  const rows = data.files.map((f) => `<li>${escapeHtml(f.name)} — ${f.status === 'box' ? 'Box file ID <code>' + escapeHtml(f.fileId) + '</code>' : escapeHtml(f.fileId)}</li>`).join('');
  const el = $('translator-library-result');
  el.className = 'parsed-preview';
  el.innerHTML = `<h4>Box library</h4><div>${escapeHtml(data.label)}</div><ul>${rows}</ul>`;
}

async function saveTranslatorArchive() {
  const { transcript } = state.translator;
  if (!transcript) { setTranslatorStatus('Nothing to save yet — transcribe first.', 'warn'); return; }
  const res = await fetch('/api/archive/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: transcript.transcript, metadata: { title: state.translator.audioName || 'episode' } }),
  });
  const data = await res.json();
  const el = $('translator-archive-results');
  el.className = 'parsed-preview';
  el.innerHTML = `<h4>Episode memory</h4><div>${data.status === 'live' ? '<span class="badge badge-live">live</span> ' : '<span class="badge badge-fallback">fallback</span> '}${escapeHtml(data.label)}</div>`;
}

async function searchTranslatorArchive() {
  const query = $('translator-archive-query').value.trim();
  if (!query) return;
  const el = $('translator-archive-results');
  el.className = 'parsed-preview';
  el.innerHTML = '<h4>Ask the archive</h4><div>Searching…</div>';
  const res = await fetch('/api/archive/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const data = await res.json();
  const rows = (data.matches || []).map((m) => `<li><strong>${escapeHtml(m.title)}</strong> — ${escapeHtml(m.text)}</li>`).join('');
  el.innerHTML = `<h4>Ask the archive</h4><div>${data.status === 'live' ? '<span class="badge badge-live">live</span> ' : '<span class="badge badge-fallback">fallback</span> '}${escapeHtml(data.label)}</div>${rows ? `<ul>${rows}</ul>` : '<p class="muted">No matches.</p>'}`;
}

/* ------------------------------------------------------------------ */
/* LIVE interpreting mode                                              */
/* ------------------------------------------------------------------ */

async function startLiveInterpreting() {
  const lang = $('translator-live-lang').value;
  if (state.mode !== 'server') {
    setLiveStatus('Live interpreting needs the Sprite server. Open it on the live Sprite.', 'err');
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    setLiveStatus('Live interpreting needs microphone access.', 'err');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.live.stream = stream;
    const recorder = new MediaRecorder(stream);
    state.live.recorder = recorder;
    state.live.chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) state.live.chunks.push(e.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      state.live.recorder = null;
      $('btn-translator-live-start').disabled = false;
      $('btn-translator-live-stop').disabled = true;
    };
    recorder.start(1000);
    state.live.active = true;
    $('btn-translator-live-start').disabled = true;
    $('btn-translator-live-stop').disabled = false;
    $('translator-live-transcript').innerHTML = '';
    $('translator-live-translation').innerHTML = '';
    setLiveStatus('<span class="recording-dot"></span>Live interpreting on — recording and translating. Stop to finish.', 'warn');

    // Chunked upload: every few seconds, post the accumulated audio to the
    // server, transcribe the chunk, translate each finished sentence, and
    // speak it. The latency label is honest: it is chunked, seconds behind.
    const CHUNK_MS = 4000;
    let sinceLastUpload = 0; let lastTranscript = '';
    const timer = setInterval(async () => {
      if (!state.live.active || !state.live.chunks.length) return;
      const blob = new Blob(state.live.chunks, { type: 'audio/webm' });
      // keep accumulated chunks so each upload is a complete recording
      sinceLastUpload += CHUNK_MS;
      try {
        const res = await fetch('/api/transcribe-chunk', { method: 'POST', body: blob });
        const data = await res.json();
        if (!data.ok) {
          setLiveStatus(`<span class="recording-dot"></span>Live: ${escapeHtml(data.label || 'chunk transcription failed')}`, 'err');
          return;
        }
        const fullTranscript = (data.transcript || '').trim(); const newTranscript = fullTranscript.startsWith(lastTranscript) ? fullTranscript.slice(lastTranscript.length).trim() : fullTranscript; if (!newTranscript) return; lastTranscript = fullTranscript; // Append only the new transcript suffix to the live transcript.
        const chunkEl = $('translator-live-transcript');
        const ts = formatTs(Math.round(sinceLastUpload / 1000));
        chunkEl.insertAdjacentHTML('beforeend', `<div><span class="ts">${ts}</span>${escapeHtml(newTranscript)}</div>`);
        chunkEl.scrollTop = chunkEl.scrollHeight;

        // Translate each finished sentence immediately.
        const sentences = splitSentences(newTranscript);
        for (const s of sentences) {
          const tr = await fetch('/api/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: s.text, targetLangs: [lang], sourceLang: 'en' }),
          });
          const tdata = await tr.json();
          const t = tdata.translations?.[0];
          const tEl = $('translator-live-translation');
          if (t && t.ok) {
            tEl.insertAdjacentHTML('beforeend', `<div><span class="ts">${ts}</span>${escapeHtml(t.text)}</div>`);
            tEl.scrollTop = tEl.scrollHeight;
            speakTranslationLive(t.text, lang);
          }
        }
      } catch (err) {
        setLiveStatus(`Live chunk failed: ${escapeHtml(err.message)}`, 'err');
      }
    }, 4000);
    state.live.timer = timer;
  } catch (err) {
    setLiveStatus(`Could not start live interpreting: ${escapeHtml(err.message)}`, 'err');
  }
}

function speakTranslationLive(text, lang) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = languageBcp47(lang);
    u.rate = 1.0;
    speechSynthesis.speak(u);
  } catch { /* voice is a bonus */ }
}

async function stopLiveInterpreting() {
  if (state.live.timer) clearInterval(state.live.timer);
  if (state.live.recorder && state.live.recorder.state !== 'inactive') state.live.recorder.stop();
  state.live.active = false;
  setLiveStatus('<strong>Live interpreting stopped.</strong> The panel labels the latency honestly — chunked, seconds behind the speaker.', 'ok');
}

function switchMode(mode) {
  state.activeMode = mode;
  document.querySelectorAll('.tab').forEach((t) => {
    const active = t.dataset.mode === mode;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  $('preset-panel').classList.toggle('hidden', mode !== 'preset');
  $('live-panel').classList.toggle('hidden', mode !== 'live');
}

/* ------------------------------------------------------------------ */
/* running the swarm                                                   */
/* ------------------------------------------------------------------ */

async function runPreset() {
  const medium = $('preset-medium').value;
  await runSwarmFlow({ mode: 'preset', medium }, 'preset');
}

async function runLive() {
  const niche = $('live-niche').value.trim();
  const text = $('live-input').value;
  // A textarea that carries CSV header rows is parsed as CSV, otherwise as
  // pasted text.
  const looksLikeCsv = /^[\s]*title\s*,\s*views/im.test(text);
  const parsed = looksLikeCsv ? parseCreatorCsv(text) : parseCreatorInput(text);
  showParsed(text, parsed);
  if (parsed.errors.length) {
    alert('Please fix the input problems listed below before running.');
    return;
  }
  await runSwarmFlow(
    { mode: 'live', medium: $('live-medium').value, niche, videos: parsed.videos, comments: parsed.comments },
    'live',
  );
}

function showParsed(text, parsed) {
  const p = parsed || parseCreatorInput(text);
  const el = $('parsed-preview');
  if (!p.parsedSummary.videoCount && !p.parsedSummary.commentCount) {
    el.innerHTML = '';
    return;
  }
  const videoList = p.videos.slice(0, 8).map((v) => `<li>${escapeHtml(v.title)} — ${formatViews(v.views)} views</li>`).join('');
  const moreVideos = p.videos.length > 8 ? `<li>…and ${p.videos.length - 8} more</li>` : '';
  const errs = p.errors.map((e) => `<div class="err">✕ ${escapeHtml(e)}</div>`).join('');
  const warns = p.warnings.map((w) => `<div class="warn">⚠ ${escapeHtml(w)}</div>`).join('');
  el.innerHTML = `
    <h4>Parsed from your input</h4>
    ${errs}${warns}
    <div>niche: <strong>${escapeHtml(p.niche || '—')}</strong> · ${p.videos.length} video(s) · ${p.comments.length} comment(s)</div>
    <ul>${videoList}${moreVideos}</ul>`;
}

async function runSwarmFlow(request, kind) {
  $('output').hidden = false;
  $('traces').innerHTML = '';
  $('stamp-wrap').innerHTML = '';
  $('proof-card').innerHTML = '';
  $('production-pack').innerHTML = '';
  $('export-panel').innerHTML = '';
  $('grade-form').innerHTML = '';
  state.run = null;

  if (state.mode === 'server') {
    const res = await fetch('/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    const { runId } = await res.json();
    const es = new EventSource(`/api/runs/${runId}/stream`);
    es.addEventListener('trace', (e) => renderTrace(JSON.parse(e.data)));
    es.addEventListener('result', (e) => {
      es.close();
      finishRun(JSON.parse(e.data));
    });
    es.addEventListener('error', (e) => {
      es.close();
      if (e.data) alert(JSON.parse(e.data).message);
    });
  } else {
    const gateways = state.gateways;
    const result = await runSwarm({
      request,
      gateways,
      store: localStore,
      delayMs: 160,
      onTrace: (trace) => renderTrace(trace),
    });
    finishRun(result);
  }
}

function finishRun(run) {
  state.run = run;
  // Highlight the trace cards that fired.
  document.querySelectorAll('.trace').forEach((t) => t.classList.add('is-done'));
  renderStamp(run.verdict);
  renderProof(run.proofCard);
  renderPack(run.pack);
  renderGradeForm(run);
  renderExport(run);
  renderGrader(state.scorecard, state.summary);
  $('output').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ------------------------------------------------------------------ */
/* renderers                                                           */
/* ------------------------------------------------------------------ */

function statusBadge(status) {
  const map = {
    live: ['badge-live', 'Live'],
    fallback: ['badge-fallback', 'Fallback'],
    seed: ['badge-seed', 'Seed'],
    local: ['badge-local', 'Local'],
  };
  const [cls, label] = map[status] || ['badge-local', status];
  return `<span class="badge ${cls}">${label}</span>`;
}

function renderTrace(trace) {
  const el = document.createElement('div');
  el.className = 'trace';
  el.innerHTML = `
    <div class="trace-head">
      <span class="trace-agent">${escapeHtml(trace.agent)}</span>
      ${statusBadge(trace.status)}
    </div>
    <div class="trace-job">${escapeHtml(trace.job)}</div>
    <div class="trace-route">${escapeHtml(trace.connector)} · ${escapeHtml(trace.route)}</div>
    <div class="trace-label">${escapeHtml(trace.label)}</div>
    <div class="trace-summary">${escapeHtml(trace.resultSummary || '')}</div>`;
  $('traces').appendChild(el);
  el.classList.add('is-working');
  setTimeout(() => el.classList.remove('is-working'), 900);
}

function renderStamp(verdict) {
  const cls = verdict === 'MAKE' ? 'make' : verdict === 'KILL' ? 'kill' : 'no-verdict';
  $('stamp-wrap').innerHTML = `
    <div class="stamp ${cls} slam">${escapeHtml(verdict)}
      <small>deterministic Judge — AI never stamps</small>
    </div>`;
  speakAloud(`Verdict: ${verdict}. ${verdict === 'MAKE' ? 'Make it.' : verdict === 'KILL' ? 'Kill it.' : 'No verdict — more evidence needed.'}`);
}

function renderProof(card) {
  const demand = card.demandEvidence.map((t) => `
    <div class="quote">
      <strong>${escapeHtml(t.theme)}</strong> — ${t.count} mention(s)
      ${t.latestDaysAgo != null ? ` · newest ${t.latestDaysAgo}d ago` : ''}
      ${t.examples.map((q) => `<div>“${escapeHtml(q)}”</div>`).join('')}
    </div>`).join('');

  const archive = card.archiveMatches.map((m) => `
    <span class="tag">${escapeHtml(m.title)} — ${m.views != null ? formatViews(m.views) + ' views' : 'archive item'}</span>`).join('');

  const research = card.research.map((r) => `
    <div class="quote">
      <div>“${escapeHtml(r.quote)}”</div>
      <span class="src">${escapeHtml(r.sourceTitle || 'no source')}${r.sourceUrl ? ` · <a href="${escapeHtml(r.sourceUrl)}" rel="noopener noreferrer">source link</a>` : ' · no source link (fallback)'}</span>
    </div>`).join('');

  const s = card.scores;
  const missing = card.missingEvidence?.length ? `<p class="missing">Missing evidence: ${card.missingEvidence.map(escapeHtml).join('; ')}.</p>` : '';
  const reasons = `<ul class="reasons">${card.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`;
  const alternatives = card.alternatives?.length
    ? `<p class="muted">Also judged: ${card.alternatives.map((a) => `“${escapeHtml(a.title)}” → ${escapeHtml(a.verdict)} (${a.total})`).join('; ')}</p>`
    : '';

  $('proof-card').innerHTML = `
    <p class="muted">${escapeHtml(card.creator.channel || '')}${card.creator.fictional ? ' · ' + escapeHtml(card.creator.label || 'fictional seed data') : ''}</p>
    <h3 style="margin:6px 0">“${escapeHtml(card.idea)}”</h3>
    <div class="score-grid">
      <div class="score-cell"><div class="label">Audience demand</div><div class="value">${s.audienceDemand.score}/${s.audienceDemand.max}</div></div>
      <div class="score-cell"><div class="label">Archive fit</div><div class="value">${s.archiveFit.score}/${s.archiveFit.max}</div></div>
      <div class="score-cell"><div class="label">Performance match</div><div class="value">${s.performanceMatch.score}/${s.performanceMatch.max}</div></div>
      <div class="score-cell"><div class="label">Research strength</div><div class="value">${s.researchStrength.score}/${s.researchStrength.max}</div></div>
      <div class="score-cell total"><div class="label">Total</div><div class="value">${s.total}/100</div></div>
    </div>
    ${missing}
    <h4 style="color:var(--amber)">Demand evidence (verbatim comments)</h4>
    ${demand || '<p class="muted">No demand evidence.</p>'}
    <h4 style="color:var(--amber)">Archive matches</h4>
    <div>${archive || '<p class="muted">No archive matches.</p>'}</div>
    <h4 style="color:var(--amber)">Research (quotes with sources)</h4>
    ${research || '<p class="muted">No sourced research claims — see the Researcher trace for the honest fallback.</p>'}
    <h4 style="color:var(--amber)">How the Judge scored it</h4>
    ${reasons}
    ${alternatives}
    <p class="hash">content hash · ${escapeHtml(card.contentHash)} · ${new Date(card.timestamp).toLocaleString()}</p>`;
}

function renderPack(pack) {
  const sections = [];
  for (const [key, value] of Object.entries(pack)) {
    if (key === 'medium') continue;
    if (Array.isArray(value)) {
      const items = value.map((v) => typeof v === 'string' ? v : formatPackValue(v)).map((t) => `<li>${escapeHtml(t)}</li>`).join('');
      sections.push(`<div class="pack-section"><h4>${escapeHtml(packLabel(key))}</h4><ul>${items}</ul></div>`);
    } else if (value && typeof value === 'object') {
      const inner = Object.entries(value).map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${escapeHtml(formatPackValue(v))}</li>`).join('');
      sections.push(`<div class="pack-section"><h4>${escapeHtml(packLabel(key))}</h4><ul>${inner}</ul></div>`);
    } else {
      sections.push(`<div class="pack-section"><h4>${escapeHtml(packLabel(key))}</h4><p>${escapeHtml(String(value))}</p></div>`);
    }
  }
  $('production-pack').innerHTML = `<p class="muted">Built by the Producer from the swarm's evidence — for ${escapeHtml(pack.medium)}.</p>${sections.join('')}`;
}

function formatPackValue(v) {
  if (Array.isArray(v)) return v.join(' · ');
  if (v && typeof v === 'object') return Object.entries(v).map(([k, val]) => `${k}: ${String(val)}`).join('; ');
  return String(v);
}

function packLabel(key) {
  const labels = {
    hook: 'Hook (first 30 seconds)',
    titles: 'Title options',
    thumbnailText: 'Thumbnail text',
    scriptOutline: 'Script outline',
    chapters: 'Chapters',
    clipMoments: 'Clip moments',
    description: 'Description draft',
    guestBrief: 'Guest / topic brief',
    rundown: 'Rundown with timings',
    questions: 'Questions',
    showNotes: 'Show notes',
    titleOptions: 'Title options',
    trendNotes: 'Trend / catalogue fit',
    releasePack: 'Release pack',
    performanceTargets: 'Performance targets',
    segmentRundown: 'Segment rundown',
    scriptBeats: 'Script beats',
    nextEpisodeCall: 'Next-episode call',
  };
  return labels[key] || key;
}

function renderGrader(scorecard, summary) {
  const graded = [...(scorecard?.predictions || [])].filter((p) => p.graded).sort((a, b) => (b.gradedAt || '').localeCompare(a.gradedAt || ''));
  const latest = graded[0];
  const card = latest
    ? `<div class="quote">
         <strong>Last graded prediction:</strong> “${escapeHtml(latest.title)}”
         <div>Judge stamped <strong>${escapeHtml(latest.verdict)}</strong> → actual <strong>${formatViews(latest.actualViews)}</strong> views →
         <span class="${latest.hit ? 'hit' : 'miss'}">${latest.hit ? 'HIT' : 'MISS'}</span></div>
         <span class="src">${escapeHtml(latest.lesson || '')}</span>
       </div>`
    : '<p class="muted">No graded predictions yet. Publish, enter the real numbers below, and the Grader writes the lesson to memory.</p>';
  $('grader-card').innerHTML = card;
}

function renderGradeForm(run) {
  if (!run) return;
  $('grade-form').innerHTML = `
    <div class="field"><span>Prediction (from this run)</span><input type="text" id="grade-title" value="${escapeHtml(run.winner.title)}" readonly /></div>
    <div class="field"><span>Verdict</span><input type="text" id="grade-verdict" value="${escapeHtml(run.verdict)}" readonly /></div>
    <div class="field"><span>Actual views</span><input type="text" id="grade-views" placeholder="e.g. 245000" /></div>
    <div class="field"><span>Outcome</span>
      <select id="grade-outcome">
        <option value="as_predicted">${escapeHtml(OUTCOME_LABELS.as_predicted)}</option>
        <option value="beat">${escapeHtml(OUTCOME_LABELS.beat)}</option>
        <option value="miss">${escapeHtml(OUTCOME_LABELS.miss)}</option>
      </select>
    </div>
    <button class="btn btn-primary" id="btn-grade">Grade it</button>
    ${state.mode === 'server' ? '<button class="btn btn-ghost" id="btn-voice">🎙 Speak the outcome</button>' : '<span class="muted" style="align-self:center">Voice transcription needs the Sprite + Deepgram gateway</span>'}`;

  $('btn-grade').addEventListener('click', submitGrade);
  const voice = $('btn-voice');
  if (voice) voice.addEventListener('click', voiceGrade);
}

async function submitGrade() {
  const title = $('grade-title').value;
  const verdict = $('grade-verdict').value;
  const views = Number($('grade-views').value.replace(/[,_\s]/g, ''));
  const outcome = $('grade-outcome').value;
  if (!views) { alert('Enter the actual views before grading.'); return; }

  let graded;
  if (state.mode === 'server') {
    const res = await fetch('/api/grade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, verdict, actual: { views, outcome } }),
    });
    const data = await res.json();
    state.scorecard = data.scorecard;
    state.summary = data.summary;
    graded = data.graded;
  } else {
    graded = gradePrediction({ title, verdict, id: `pred-${Date.now().toString(36)}` }, { views, outcome });
    state.scorecard.predictions = state.scorecard.predictions || [];
    state.scorecard.predictions.push({ ...graded, graded: true });
    localStore.saveScorecard(state.scorecard);
    state.summary = summarizeScorecard(state.scorecard);
  }
  renderGrader(state.scorecard, state.summary);
  renderScorecard();
  alert(`Graded: ${graded.hit ? 'HIT' : 'MISS'}\n\n${graded.lesson}`);
}

async function voiceGrade() {
  const out = await recordOnce();
  if (!out) return;
  $('grade-outcome').value = mapOutcome(out.transcript);
}

function mapOutcome(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(miss|flop|failed|bad)\b/.test(t)) return 'miss';
  if (/\b(beat|outperform|crushed|huge)\b/.test(t)) return 'beat';
  return 'as_predicted';
}

function recordOnce() {
  return new Promise((resolve) => {
    if (!navigator.mediaDevices?.getUserMedia) { resolve(null); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (!chunks.length) { resolve(null); return; }
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        try {
          const res = await fetch('/api/voice', { method: 'POST', body: blob });
          resolve(await res.json());
        } catch {
          resolve({ ok: false, label: 'Deepgram gateway unreachable — type the outcome instead' });
        }
      };
      recorder.start();
      setTimeout(() => recorder.stop(), 5000);
    }).catch(() => resolve(null));
  });
}

function renderExport(run) {
  $('export-panel').innerHTML = `<button class="btn" id="btn-export">Save pack + proof card to Box</button> <span id="export-result" class="muted"></span>`;
  $('btn-export').addEventListener('click', async () => {
    if (state.mode === 'server') {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: run.runId }),
      });
      const out = await res.json();
      $('export-result').textContent = out.label || out.error || '';
      if (out.ok && out.status === 'local-export') {
        const a = document.createElement('a');
        a.href = '/api/export-file?path=' + encodeURIComponent(out.path);
        a.download = '';
        a.click();
      }
    } else {
      // Static preview: honest local download, labelled as such.
      const text = `STAGE 7 production pack + proof card\n${run.runId} · ${run.medium} · ${run.verdict}\n\nPACK\n${JSON.stringify(run.pack, null, 2)}\n\nPROOF CARD\n${JSON.stringify(run.proofCard, null, 2)}`;
      const blob = new Blob([text], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `stage7-${run.runId}-${run.verdict}.txt`;
      a.click();
      $('export-result').textContent = 'Box needs the Sprite + connector gateway — saved as a local file export instead.';
    }
  });
}

function renderScorecard() {
  const sc = state.scorecard || { predictions: [], lessons: [] };
  const sum = state.summary || summarizeScorecard(sc);
  const rows = (sc.predictions || []).map((p) => `
    <tr>
      <td>${escapeHtml(p.title)}</td>
      <td>${escapeHtml(p.verdict)}</td>
      <td>${p.graded ? formatViews(p.actualViews) : '—'}</td>
      <td>${p.graded ? (p.hit ? '<span class="hit">HIT</span>' : '<span class="miss">MISS</span>') : '<span class="muted">pending</span>'}</td>
    </tr>`).join('');
  $('scorecard').innerHTML = `
    <div class="score-grid">
      <div class="score-cell"><div class="label">Predictions</div><div class="value">${sum.totalPredictions}</div></div>
      <div class="score-cell"><div class="label">Graded</div><div class="value">${sum.gradedCount}</div></div>
      <div class="score-cell"><div class="label">Hits</div><div class="value">${sum.hitCount}</div></div>
      <div class="score-cell total"><div class="label">Hit rate</div><div class="value">${Math.round(sum.hitRate * 100)}%</div></div>
    </div>
    ${rows ? `<table class="scorecard-table"><thead><tr><th>Prediction</th><th>Verdict</th><th>Actual views</th><th>Outcome</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
    ${sc.lessons?.length ? `<h4 style="color:var(--amber);margin-top:14px">Lessons in memory</h4><ul class="limits">${sc.lessons.slice(-5).reverse().map((l) => `<li>${escapeHtml(l.lesson)}</li>`).join('')}</ul>` : ''}`;
}

async function speakAloud(text) {
  try {
    const res = await fetch('/api/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const type = res.headers.get('content-type') || '';
    if (res.ok && type.includes('audio')) {
      const url = URL.createObjectURL(await res.blob());
      await new Audio(url).play();
      return;
    }
  } catch { /* fall through to the browser voice */ }
  try {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch { /* on-device voice is a bonus, never a requirement */ }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

boot();
