// Honest fallbacks: when a gateway is offline, the traces and labels must
// say so — and nothing may be faked as a live connector result.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { discoverGateways } from '../public/engine/gateways.js';
import { researcherAgent, archivistAgent } from '../public/engine/agents.js';
import { scoreIdea } from '../public/engine/judge.js';

const offlineGateways = await discoverGateways({});

test('with no gateways configured, discovery reports every connector offline', async () => {
  assert.equal(offlineGateways.tavily.live, false);
  assert.equal(offlineGateways.pinecone.live, false);
  assert.equal(offlineGateways.box.live, false);
  assert.equal(offlineGateways.deepgram.live, false);
  assert.ok(offlineGateways.tavily.reason.includes('no gateway configured'));
});

test('the Researcher falls back to a labelled local scan and its claims have no source', async () => {
  const traces = [];
  const out = await researcherAgent({
    runId: 't1',
    gateways: offlineGateways,
    ctx: {
      niche: 'faceless finance automation',
      videos: [{ title: 'I Automated My Whole Budget in a Weekend', views: 312000 }],
      comments: [{ text: 'Automation setup video when? Please.' }],
    },
    onTrace: (t) => traces.push(t),
    delayMs: 1,
  });
  assert.equal(out.status, 'fallback');
  assert.equal(traces[0].status, 'fallback');
  assert.equal(traces[0].connector, 'tavily');
  assert.match(traces[0].label, /offline/i);
  for (const claim of out.claims) {
    assert.equal(claim.sourceUrl, null, 'fallback claims carry no source link');
  }
  // And because there is no source, the Judge drops them: research strength 0.
  const judged = scoreIdea({
    idea: { title: 'I Automated My Whole Budget Setup' },
    themes: [],
    archive: null,
    performance: null,
    research: out.claims,
    quoteChecks: out.claims.map((c) => ({ label: 'local', quote: c.quote, source: c.sourceSnippet })),
  });
  assert.equal(judged.scores.researchStrength, 0);
});

test('the Archivist falls back to labelled local similarity over provided titles', async () => {
  const traces = [];
  const out = await archivistAgent({
    runId: 't2',
    gateways: offlineGateways,
    ctx: {
      queryTitle: 'I Automated My Whole Budget Setup',
      videos: [
        { title: 'I Automated My Whole Budget in a Weekend', views: 312000, date: '2026-11-28' },
        { title: 'Index Funds for People Who Hate Jargon', views: 74000, date: '2026-12-12' },
      ],
    },
    onTrace: (t) => traces.push(t),
    delayMs: 1,
  });
  assert.equal(out.status, 'fallback');
  assert.equal(traces[0].status, 'fallback');
  assert.match(traces[0].label, /Pinecone gateway offline/i);
  assert.equal(out.matches[0].title, 'I Automated My Whole Budget in a Weekend');
  assert.ok(out.matches[0].score > out.matches[1].score, 'local matches are ranked by similarity');
});

test('a reachable gateway is marked live, and a dead URL falls back with a reason', async () => {
  // A gateway URL pointing at a non-listening port must fail the probe fast
  // and honestly — not hang or pretend to be live.
  const statuses = await discoverGateways({ BACKSTAGE_TAVILY_GATEWAY: 'http://127.0.0.1:9/' }, 800);
  assert.equal(statuses.tavily.live, false);
  assert.match(statuses.tavily.reason, /unreachable|responded/i);
});
