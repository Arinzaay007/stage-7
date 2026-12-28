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
      const res2 = await callGateway(gateways.deepgram, '/deepgram/transcribe', {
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
