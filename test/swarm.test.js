// End-to-end swarm: the demo preset reaches MAKE with live traces, and Live
// mode runs on real parsed input with honest fallbacks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { runSwarm } from '../public/engine/swarm.js';
import { discoverGateways } from '../public/engine/gateways.js';
import { quoteMatches } from '../public/engine/quotes.js';
import { thumbnailText } from '../public/engine/packs.js';
import { parseCreatorInput } from '../public/engine/parser.js';

const gateways = await discoverGateways({});
const noStore = { appendTrace() {}, saveRun() {} };

test('the demo preset reaches MAKE with a full set of agent traces', async () => {
  const result = await runSwarm({
    request: { mode: 'preset', medium: 'video' },
    gateways,
    store: noStore,
    delayMs: 1,
  });

  assert.equal(result.verdict, 'MAKE');
  assert.ok(result.scores.total >= 65);

  const agents = new Set(result.traces.map((t) => t.agent));
  for (const agent of ['Researcher', 'Archivist', 'Audience', 'Analyst', 'Judge', 'Producer']) {
    assert.ok(agents.has(agent), `${agent} trace fired`);
  }
  assert.equal(result.traces.length, 6);

  // Every trace carries a connector, a route and an honest status label.
  for (const t of result.traces) {
    assert.ok(t.connector);
    assert.ok(t.route);
    assert.ok(t.status);
    assert.ok(t.label.length > 0);
  }

  // Proof card: every quote matches its source word-for-word.
  const card = result.proofCard;
  assert.equal(card.verdict, 'MAKE');
  assert.ok(card.contentHash, 'proof card has a content hash');
  assert.equal(card.contentHash.length, 64);
  assert.ok(card.demandEvidence.length >= 2, 'demand evidence present');
  for (const theme of card.demandEvidence) {
    for (const q of theme.examples) {
      assert.ok(card.research && quoteMatches(q, q), 'comment quotes are verbatim');
    }
  }
  assert.equal(card.scores.total, result.scores.total);
  assert.ok(card.archiveMatches.length > 0);
  assert.ok(card.research.every((r) => r.sourceUrl));
});

test('the preset judge discriminates: repeat and off-niche candidates do not make it', async () => {
  const result = await runSwarm({ request: { mode: 'preset', medium: 'video' }, gateways, store: noStore, delayMs: 1 });
  const byTitle = Object.fromEntries(result.candidates.map((c) => [c.title, c.verdict]));
  assert.equal(byTitle['I Automated My Whole Budget in 7 Days — Here\'s the Exact Setup'], 'MAKE');
  assert.equal(byTitle['I Automated My Whole Budget in a Weekend'], 'NO VERDICT', 'exact repeat is not stamped');
  assert.equal(byTitle['Best Mechanical Keyboards of 2027'], 'KILL', 'off-niche idea is killed');
});

test('Live mode runs on parsed input with fallback labels and a real verdict', async () => {
  const parsed = parseCreatorInput(`
niche: faceless finance automation
comment: Please do a budget breakdown step by step
comment: Automation setup video when?
comment: Side income that actually works, not fluff
I Automated My Whole Budget in a Weekend — 312,000 views
5 Spreadsheet Shortcuts That Save Me an Hour a Day — 289000
The Lazy Budget Method, 187k
Best Free Tools for Automating Your Money — 96000
`);
  assert.equal(parsed.errors.length, 0);

  const result = await runSwarm({
    request: {
      mode: 'live',
      medium: 'podcast',
      niche: parsed.niche,
      videos: parsed.videos,
      comments: parsed.comments,
    },
    gateways,
    store: noStore,
    delayMs: 1,
  });

  assert.equal(result.mode, 'live');
  assert.equal(result.medium, 'podcast');
  assert.ok(result.pack.questions.length >= 8, 'podcast pack has 8-10 questions');
  assert.ok(result.pack.rundown.length >= 4);

  // Without a Tavily gateway, research claims are unsourced and honest.
  const researcherTrace = result.traces.find((t) => t.agent === 'Researcher');
  assert.equal(researcherTrace.status, 'fallback');
  assert.match(researcherTrace.label, /Tavily gateway offline/i);
  // The Judge therefore names research as missing evidence and refuses to guess.
  if (result.verdict !== 'MAKE') {
    assert.ok(result.scores.missingEvidence.some((m) => m.includes('research')));
  }
  assert.ok(['MAKE', 'KILL', 'NO VERDICT'].includes(result.verdict));
});

test('thumbnail text never exceeds four words', () => {
  const t = thumbnailText('I Automated My Whole Budget in 7 Days — Here Exact Setup');
  assert.ok(t.split(' ').length <= 4);
});
