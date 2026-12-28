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

const $ = (id) => document.getElementById(id);

const state = {
  mode: 'local', // 'server' | 'local'
  gateways: null,
  scorecard: null,
  summary: null,
  run: null,
  activeMode: 'preset',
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

  document.querySelectorAll('.tab').forEach((tab) => {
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
