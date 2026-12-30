// STAGE 7 server — runs on a Fly.io Sprite.
//
// Serves the studio UI, runs the swarm engine, streams agent traces live over
// SSE, persists memory (traces, runs, scorecard, lessons, exports) to disk,
// and proxies the Sprites connector gateways. No API key ever enters this
// process: gateways attach credentials, this Sprite only ever sends requests.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { discoverGateways, callGateway, CONNECTOR_JOBS } from './public/engine/gateways.js';
import { runSwarm, seedScorecard } from './public/engine/swarm.js';
import { gradePrediction, summarizeScorecard } from './public/engine/grader.js';
import { translatorAgent, translateToLangs, buildLiveInterpretation } from './public/engine/translator.js';
import { parseTranscript } from './public/engine/translate.js';
import { createFileStore } from './src/fileStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

const store = createFileStore(DATA_DIR);
if (!store.getScorecard()) {
  // First boot on a fresh Sprite: seed the demo scorecard so the Grader card
  // has a real prediction-vs-reality to show. Clearly labelled as fictional.
  store.saveScorecard(seedScorecard());
}

const gateways = await discoverGateways(process.env);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Live run registry: runId -> { listeners: Set<res>, done }
const runs = new Map();

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req, limitBytes = 2_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}

function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      // Unknown route: send the studio (single-page app).
      fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) => {
        if (e2) { sendJson(res, 404, { error: 'not found' }); return; }
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(html);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

function sseSend(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function startRun(request) {
  const runId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const entry = { listeners: new Set(), done: false };
  runs.set(runId, entry);

  // The swarm runs in the background: the POST returns the runId immediately
  // so the client can open the SSE stream and watch traces fire live.
  runSwarm({
    runId,
    request,
    gateways,
    store,
    delayMs: Number(process.env.SWARM_DELAY_MS || 130),
    onTrace: (trace) => {
      for (const l of entry.listeners) sseSend(l, 'trace', trace);
    },
  }).then((result) => {
    for (const l of entry.listeners) {
      sseSend(l, 'result', result);
      l.end();
    }
    entry.done = true;
    entry.result = result;
  }).catch((err) => {
    console.error(`run ${runId} failed:`, err);
    entry.error = { message: err.message };
    for (const l of entry.listeners) {
      sseSend(l, 'error', entry.error);
      l.end();
    }
    entry.done = true;
  });

  // Keep completed runs briefly so late pollers can fetch the result.
  setTimeout(() => { if (entry.done) runs.delete(runId); }, 60_000);
  return runId;
}

function gradeAndSave(payload) {
  const prediction = {
    id: payload.predictionId || `pred-${Date.now().toString(36)}`,
    title: payload.title,
    verdict: payload.verdict,
    predictedNote: payload.predictedNote || null,
    createdAt: payload.createdAt || new Date().toISOString(),
  };
  const graded = gradePrediction(prediction, { views: payload.actual?.views, outcome: payload.actual?.outcome });

  const scorecard = store.getScorecard() || seedScorecard();
  scorecard.predictions = scorecard.predictions || [];
  const idx = scorecard.predictions.findIndex((p) => p.id === graded.predictionId);
  if (idx >= 0) scorecard.predictions[idx] = { ...scorecard.predictions[idx], ...graded };
  else scorecard.predictions.push({ ...prediction, ...graded });
  scorecard.lessons = scorecard.lessons || [];
  scorecard.lessons.push({ title: graded.title, lesson: graded.lesson, at: graded.gradedAt });
  store.saveScorecard(scorecard);

  return { graded, scorecard, summary: summarizeScorecard(scorecard) };
}

async function handleExport(payload) {
  const run = store.getRun(payload.runId) || payload.run;
  if (!run?.pack || !run?.proofCard) {
    return { ok: false, status: 'error', error: 'run not found' };
  }

  const lines = [
    `STAGE 7 PRODUCTION PACK + PROOF CARD`,
    `Run: ${run.runId} · Medium: ${run.medium} · ${run.createdAt}`,
    `Verdict: ${run.verdict} for "${run.winner.title}" (${run.scores.total}/100)`,
    '',
    '--- PRODUCTION PACK ---',
    JSON.stringify(run.pack, null, 2),
    '',
    '--- PROOF CARD ---',
    JSON.stringify(run.proofCard, null, 2),
    '',
  ];
  const content = lines.join('\n');

  if (gateways.box?.live) {
    try {
      const form = new FormData();
      form.append(
        'attributes',
        JSON.stringify({
          name: 'stage7-' + run.runId + '-' + run.verdict + '.txt',
          parent: { id: '0' },
        }),
      );
      form.append('file', new Blob([content], { type: 'text/plain' }));
      const res = await fetch(gateways.box.url + '/upload/files/content', {
        method: 'POST',
        body: form,
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.entries?.[0]?.id) {
        return {
          ok: true,
          status: 'box',
          label: 'Saved to Box (connector live)',
          path: data.entries[0].name,
          fileId: data.entries[0].id,
        };
      }
    } catch {
      // fall through to the local export below
    }
  }

  // Honest fallback: local export on the Sprite, labelled as such.
  const file = store.saveExport(`${run.runId}-${run.verdict}.txt`, content);
  return {
    ok: true,
    status: 'local-export',
    label: `Box gateway offline (${gateways.box?.reason || 'not configured'}) — saved as a local export on the Sprite`,
    path: file,
    content,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;

  try {
    if (p === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        mode: 'sprite',
        memory: store.kind,
        gateways: Object.fromEntries(Object.entries(gateways).map(([k, v]) => [k, { live: v.live, reason: v.reason }])),
      });
      return;
    }

    if (p === '/api/connectors') {
      sendJson(res, 200, {
        jobs: CONNECTOR_JOBS,
        statuses: Object.fromEntries(Object.entries(gateways).map(([k, v]) => [k, { live: v.live, reason: v.reason, url: v.url ? 'configured' : null }])),
      });
      return;
    }

    if (p === '/api/runs' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const runId = await startRun(body);
      sendJson(res, 202, { runId });
      return;
    }

    const runMatch = p.match(/^\/api\/runs\/([\w-]+)$/);
    if (runMatch) {
      const run = store.getRun(runMatch[1]);
      if (!run) { sendJson(res, 404, { error: 'run not found' }); return; }
      sendJson(res, 200, run);
      return;
    }

    const streamMatch = p.match(/^\/api\/runs\/([\w-]+)\/stream$/);
    if (streamMatch) {
      const runId = streamMatch[1];
      const entry = runs.get(runId);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      if (!entry) {
        const run = store.getRun(runId);
        if (run) {
          for (const t of store.getTraces(runId)) sseSend(res, 'trace', t);
          sseSend(res, 'result', run);
        } else {
          sseSend(res, 'error', { message: 'run not found' });
        }
        res.end();
        return;
      }
      entry.listeners.add(res);
      req.on('close', () => entry.listeners.delete(res));
      if (entry.done) {
        if (entry.result) {
          sseSend(res, 'result', entry.result);
        } else {
          sseSend(res, 'error', entry.error || { message: 'run failed' });
        }
        res.end();
      }
      return;
    }

    if (p === '/api/grade' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const { graded, scorecard, summary } = gradeAndSave(body);
      sendJson(res, 200, { graded, summary, scorecard });
      return;
    }

    if (p === '/api/scorecard') {
      const scorecard = store.getScorecard() || seedScorecard();
      sendJson(res, 200, { scorecard, summary: summarizeScorecard(scorecard) });
      return;
    }

    if (p === '/api/export' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const out = await handleExport(body);
      sendJson(res, out.ok ? 200 : 400, out);
      return;
    }

    if (p === '/api/export-file' && req.method === 'GET') {
      // Download a previously written local export (fallback path only —
      // Box writes go to the connector, not the Sprite's disk).
      const wanted = url.searchParams.get('path') || '';
      const file = path.normalize(path.join(DATA_DIR, 'exports', path.basename(wanted)));
      if (!file.startsWith(path.join(DATA_DIR, 'exports'))) {
        sendJson(res, 403, { error: 'forbidden' });
        return;
      }
      fs.readFile(file, (err, data) => {
        if (err) { sendJson(res, 404, { error: 'not found' }); return; }
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${path.basename(file)}"`,
        });
        res.end(data);
      });
      return;
    }

    if (p === '/api/speak' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const text = String(body?.text || '').slice(0, 300);
      if (!text || !gateways.deepgram?.live || !gateways.deepgram.url) return sendJson(res, 200, { ok: false });
      const r = await fetch(`${gateways.deepgram.url}/v1/speak?model=aura-2-orion-en`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!r.ok) return sendJson(res, 200, { ok: false, status: r.status });
      const audio = Buffer.from(await r.arrayBuffer());
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': audio.length });
      return res.end(audio);
    }

    // ---- THE TRANSLATOR: transcribe a finished recording --------------
    if (p === '/api/transcribe' && req.method === 'POST') {
      const audio = await readBody(req, 25_000_000);
      if (!gateways.deepgram?.live) {
        sendJson(res, 200, {
          ok: false,
          status: 'offline',
          label: `Deepgram gateway offline (${gateways.deepgram?.reason || 'not configured'}) — transcription needs the gateway, nothing is invented`,
        });
        return;
      }
      const res2 = await callGateway(gateways.deepgram, '/v1/listen?model=nova-2&smart_format=true', {
        method: 'POST',
        body: audio,
        raw: true,
        headers: { 'Content-Type': req.headers['content-type'] || 'audio/webm' },
      });
      if (res2.ok) {
        const parsed = parseTranscript(res2.data);
        sendJson(res, 200, { ok: true, status: 'live', transcript: parsed.transcript, segments: parsed.segments, words: parsed.words });
      } else {
        sendJson(res, 200, { ok: false, status: 'error', label: res2.error || 'Deepgram gateway call failed' });
      }
      return;
    }

    // ---- THE TRANSLATOR: translate text into listener languages -------
    if (p === '/api/translate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const text = String(body?.text || '');
      const targetLangs = Array.isArray(body?.targetLangs) ? body.targetLangs.filter(Boolean) : [];
      const sourceLang = String(body?.sourceLang || 'en');
      if (!text || !targetLangs.length) {
        sendJson(res, 200, { ok: false, status: 'error', label: 'text and at least one target language are required' });
        return;
      }
      const out = await translateToLangs(text, targetLangs, sourceLang);
      sendJson(res, 200, {
        ok: out.ok,
        source: out.source,
        translations: out.translations,
        label: out.source === 'live'
          ? 'MyMemory answered — live translations'
          : 'MyMemory fallback — translations unavailable, none invented',
      });
      return;
    }

    // ---- LIVE interpreting mode: transcribe one audio chunk ----------
    if (p === '/api/transcribe-chunk' && req.method === 'POST') {
      const audio = await readBody(req, 25_000_000);
      if (!gateways.deepgram?.live) {
        sendJson(res, 200, {
          ok: false,
          status: 'offline',
          label: `Deepgram gateway offline (${gateways.deepgram?.reason || 'not configured'}) — live interpreting needs the gateway`,
        });
        return;
      }
      const res2 = await callGateway(gateways.deepgram, '/v1/listen?model=nova-2&smart_format=true', {
        method: 'POST',
        body: audio,
        raw: true,
        headers: { 'Content-Type': req.headers['content-type'] || 'audio/webm' },
      });
      if (res2.ok) {
        const parsed = parseTranscript(res2.data);
        sendJson(res, 200, { ok: true, status: 'live', transcript: parsed.transcript, segments: parsed.segments });
      } else {
        sendJson(res, 200, { ok: false, status: 'error', label: res2.error || 'Deepgram gateway call failed' });
      }
      return;
    }

    // ---- Pinecone episode memory: embed a transcript -----------------
    if (p === '/api/archive/embed' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const text = String(body?.text || '');
      const meta = body?.metadata || {};
      if (!text) { sendJson(res, 200, { ok: false, status: 'error', label: 'text is required' }); return; }
      if (!gateways.pinecone?.live) {
        // Keep a local copy anyway — the archive search fallback reads it when
        // the Pinecone gateway is offline.
        store.saveEpisode({
          title: meta.title || 'episode',
          text,
          type: 'episode',
          metadata: meta,
          savedAt: new Date().toISOString(),
        });
        sendJson(res, 200, {
          ok: false,
          status: 'offline',
          label: `Pinecone gateway offline (${gateways.pinecone?.reason || 'not configured'}) — episode saved locally on the Sprite`,
        });
        return;
      }
      const headers = { 'X-Pinecone-API-Version': '2025-04' };
      const index = String(body?.index || process.env.STAGE7_PINECONE_INDEX || 'creator-archive');
      const embed = await callGateway(gateways.pinecone, '/embed', {
        method: 'POST',
        headers,
        body: { model: 'multilingual-e5-large', parameters: { input_type: 'passage' }, inputs: [{ text }] },
      });
      const vectors = embed.data?.data || embed.data?.embeddings || [];
      const values = vectors[0]?.values || vectors[0]?.embedding;
      if (!embed.ok || !values) {
        sendJson(res, 200, { ok: false, status: 'error', label: embed.error || 'Pinecone embedding failed' });
        return;
      }
      const up = await callGateway(gateways.pinecone, `/indexes/${index}/vectors/upsert`, {
        method: 'POST',
        headers,
        body: {
          namespace: 'default',
          vectors: [{
            id: `episode-${Date.now().toString(36)}`,
            values,
            metadata: { type: 'episode', ...meta },
          }],
        },
      });
      // Always keep a local copy too — the archive search fallback reads it
      // when the Pinecone gateway is offline.
      store.saveEpisode({
        title: meta.title || 'episode',
        text,
        type: 'episode',
        metadata: meta,
        savedAt: new Date().toISOString(),
      });
      sendJson(res, 200, {
        ok: up.ok,
        status: up.ok ? 'live' : 'error',
        label: up.ok ? 'Transcript embedded into the archive (Pinecone live)' : (up.error || 'Pinecone upsert failed'),
        fileId: up.ok ? 'pinecone:episode' : null,
      });
      return;
    }

    // ---- Pinecone episode memory: ask the archive -------------------
    if (p === '/api/archive/search' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const query = String(body?.query || '');
      if (!query) { sendJson(res, 200, { ok: false, status: 'error', label: 'query is required' }); return; }
      if (!gateways.pinecone?.live) {
        // Honest fallback: local keyword search over episodes saved on disk.
        const episodes = store.getEpisodes ? store.getEpisodes() : [];
        const matches = episodes
          .map((e) => ({ ...e, score: e.text.toLowerCase().includes(query.toLowerCase()) ? 1 : 0 }))
          .filter((m) => m.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 5);
        sendJson(res, 200, {
          ok: matches.length > 0,
          status: 'fallback',
          label: `Pinecone gateway offline (${gateways.pinecone?.reason || 'not configured'}) — local keyword search over saved episodes`,
          matches,
        });
        return;
      }
      const headers = { 'X-Pinecone-API-Version': '2025-04' };
      const index = String(body?.index || process.env.STAGE7_PINECONE_INDEX || 'creator-archive');
      const embed = await callGateway(gateways.pinecone, '/embed', {
        method: 'POST',
        headers,
        body: { model: 'multilingual-e5-large', parameters: { input_type: 'query' }, inputs: [{ text: query }] },
      });
      const vectors = embed.data?.data || embed.data?.embeddings || [];
      const values = vectors[0]?.values || vectors[0]?.embedding;
      if (!embed.ok || !values) {
        sendJson(res, 200, { ok: false, status: 'error', label: embed.error || 'Pinecone embedding failed' });
        return;
      }
      const res2 = await callGateway(gateways.pinecone, `/indexes/${index}/query`, {
        method: 'POST',
        headers,
        body: { vector: values, topK: 5, namespace: 'default', includeMetadata: true },
      });
      if (res2.ok) {
        const matches = (res2.data?.matches || []).map((m) => ({
          title: m.metadata?.title || 'episode moment',
          text: m.metadata?.text || m.metadata?.snippet || '',
          type: m.metadata?.type || 'episode',
          score: m.score ?? null,
        }));
        sendJson(res, 200, { ok: true, status: 'live', label: 'Asked the archive by meaning (Pinecone live)', matches });
      } else {
        sendJson(res, 200, { ok: false, status: 'error', label: res2.error || 'Pinecone query failed' });
      }
      return;
    }

    // ---- Box library: save the transcript + each language version ----
    if (p === '/api/library' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const files = Array.isArray(body?.files) ? body.files : [];
      if (!files.length) { sendJson(res, 200, { ok: false, status: 'error', label: 'files are required' }); return; }
      if (gateways.box?.live) {
        const saved = [];
        for (const f of files) {
          try {
            const form = new FormData();
            form.append('attributes', JSON.stringify({ name: f.name, parent: { id: '0' } }));
            form.append('file', new Blob([f.content], { type: 'text/plain' }));
            const r = await fetch(gateways.box.url + '/upload/files/content', { method: 'POST', body: form });
            const data = await r.json().catch(() => null);
            if (r.ok && data?.entries?.[0]?.id) {
              saved.push({ name: f.name, fileId: data.entries[0].id, status: 'box' });
            } else {
              saved.push({ name: f.name, fileId: null, status: 'error' });
            }
          } catch {
            saved.push({ name: f.name, fileId: null, status: 'error' });
          }
        }
        const allOk = saved.every((s) => s.status === 'box');
        sendJson(res, 200, {
          ok: allOk,
          status: allOk ? 'box' : 'error',
          label: allOk ? 'Saved to Box (connector live)' : 'Some Box uploads failed — see file statuses',
          files: saved,
        });
        return;
      }
      // Honest fallback: local files on the Sprite, labelled.
      const saved = files.map((f) => {
        const file = store.saveExport(f.name, f.content);
        return { name: f.name, fileId: `local:${path.basename(file)}`, status: 'local-export' };
      });
      sendJson(res, 200, {
        ok: true,
        status: 'local-export',
        label: `Box gateway offline (${gateways.box?.reason || 'not configured'}) — saved as local files on the Sprite`,
        files: saved,
      });
      return;
    }

    if (p === '/api/voice' && req.method === 'POST') {
      const audio = await readBody(req, 20_000_000);
      if (!gateways.deepgram?.live) {
        sendJson(res, 200, {
          ok: false,
          status: 'offline',
          label: `Deepgram gateway offline (${gateways.deepgram?.reason || 'not configured'}) — type your verdict instead`,
        });
        return;
      }
      const res2 = await callGateway(gateways.deepgram, '/v1/listen?model=nova-2&smart_format=true', {
        method: 'POST',
        body: audio,
        raw: true,
        headers: { 'Content-Type': req.headers['content-type'] || 'audio/webm' },
      });
      if (res2.ok) {
        sendJson(res, 200, { ok: true, status: 'live', transcript: res2.data?.transcript || '' });
      } else {
        sendJson(res, 200, { ok: false, status: 'error', label: res2.error || 'Deepgram gateway call failed' });
      }
      return;
    }

    if (p.startsWith('/api/')) {
      sendJson(res, 404, { error: 'unknown endpoint' });
      return;
    }

    serveStatic(req, res, p);
  } catch (err) {
    sendJson(res, 400, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  const live = Object.entries(gateways).filter(([, v]) => v.live).map(([k]) => k);
  console.log(`STAGE 7 studio listening on http://${HOST}:${PORT}`);
  console.log(`Memory: ${store.kind} at ${DATA_DIR}`);
  console.log(`Connectors live: ${live.length ? live.join(', ') : 'none — running on honest fallbacks'}`);
});
