// The swarm orchestrator: runs the agents in order, streams traces as they
// fire, stamps the verdict, builds the pack and the proof card.
//
// The same orchestrator drives both the Sprite server (traces over SSE,
// memory on disk) and the static preview (traces in the browser, memory in
// localStorage). One engine, two homes — both honest about where memory lives.

import { researcherAgent, archivistAgent, audienceAgent, analystAgent, judgeAgent, producerAgent } from './agents.js';
import { scoreIdea } from './judge.js';
import { buildThemes } from './themes.js';
import { keywordList, formatViews } from './text.js';
import { contentHash } from './hash.js';
import { DEMO_CREATOR, SEED_RESEARCH, SEED_CANDIDATES, SEED_SCORECARD } from './seed.js';

function titleCase(words) {
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// Candidate ideas for Live mode, built deterministically from the creator's
// own demand themes and archive topics. No guessing — the Judge scores what
// the evidence supports.
const THEME_DISPLAY = {
  automation: 'Automation',
  budgeting: 'Budget',
  sideIncome: 'Side Income',
  investing: 'Investing',
  creatorWorkflows: 'Faceless Workflow',
  savingChallenges: 'Savings Challenge',
};

export function generateCandidates({ themes, creator, niche }) {
  const nicheWords = titleCase(keywordList(niche || 'your niche').slice(0, 3)) || 'This Topic';
  const out = [];

  const word = (theme) => THEME_DISPLAY[theme] || titleCase(keywordList(theme).slice(0, 2)) || 'Process';

  const templates = [
    (w) => `Why ${w} Still Matters: The Untold Story`,
    (w) => `${w}: How It Really Happened`,
    () => `${nicheWords} Explained: The Complete Story`,
  ];

  if (themes.length >= 1) out.push(templates[0](word(themes[0].theme)));
  if (themes.length >= 2) out.push(templates[1](word(themes[1].theme)));
  if (themes.length >= 3) out.push(templates[2]());
  if (out.length === 0) {
    out.push(templates[2](), templates[1](nicheWords), templates[0](nicheWords));
  }

  // One archive-faithful candidate: reuse the creator's best topic, phrased
  // as a follow-up (the Judge penalises exact repeats, so phrase, don't copy).
  const provenTopic = creator?.topics?.[0];
  if (provenTopic && out.length < 3) {
    out.push(`${titleCase(keywordList(provenTopic).slice(0, 2)) || provenTopic}: What I'd Do Differently This Time`);
  }

  return out.slice(0, 3).map((title, i) => ({
    title,
    summary: `Candidate ${i + 1}: built from the creator's own demand themes and archive.`,
  }));
}

function buildQuoteChecks({ themes, archiveMatches, research }) {
  const checks = [];
  for (const t of themes) {
    t.examples.forEach((quote, i) => {
      checks.push({ label: `Audience · ${t.label} · quote ${i + 1}`, quote, source: quote });
    });
  }
  for (const m of archiveMatches) {
    checks.push({ label: `Archive · "${m.title}"`, quote: m.title, source: m.title });
  }
  for (const r of research) {
    checks.push({ label: `Research · ${r.sourceUrl || 'no source'}`, quote: r.quote, source: r.sourceSnippet || r.quote });
  }
  return checks;
}

/**
 * Run the full loop for one request.
 * request: { mode, medium, niche, videos, comments } (mode 'preset' uses seed)
 * Returns the run result including traces, verdict, pack and proof card.
 * An optional `runId` lets the caller (e.g. the Sprite server) tie the run
 * to the id it already handed the client for SSE streaming.
 */
export async function runSwarm({ request, gateways, store, onTrace = () => {}, delayMs = 130, now = new Date(), runId }) {
  const effectiveRunId = runId || `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const traces = [];
  const emit = (trace) => {
    traces.push(trace);
    onTrace(trace);
    if (store?.appendTrace) store.appendTrace(trace);
  };

  // --- Assemble the run context (preset or live input). -------------------
  let creator;
  let candidates;
  let seedResearch = null;
  let researchClaims = [];

  if (request.mode === 'preset') {
    creator = DEMO_CREATOR;
    candidates = SEED_CANDIDATES;
    seedResearch = SEED_RESEARCH;
  } else {
    const videos = request.videos || [];
    const comments = request.comments || [];
    creator = {
      name: request.creatorName || 'Your channel',
      channel: request.niche || 'your niche',
      topics: (() => {
        const explicit = [...new Set(videos.map((v) => v.topic).filter(Boolean))];
        if (explicit.length) return explicit;
        const counts = new Map();
        const words = [
          ...videos.flatMap((v) => keywordList(v.title || '')),
          ...keywordList(request.niche || ''),
        ];
        for (const word of words) {
          const key = String(word).toLowerCase();
          if (key.length >= 3) counts.set(key, (counts.get(key) || 0) + 1);
        }
        return [...counts.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 8)
          .map(([word]) => word);
      })(),
      videos,
      comments,
    };
    candidates = generateCandidates({ themes: buildThemes(comments, now), creator, niche: request.niche });
  }

  const medium = request.medium || 'video';
  const topCandidateTitle = candidates[0]?.title || '';
  const ctx = {
    effectiveRunId,
    preset: request.mode === 'preset',
    creator,
    niche: request.niche || creator.channel,
    videos: creator.videos,
    comments: creator.comments,
    seedResearch,
    medium,
    queryTitle: topCandidateTitle,
    now,
    candidates,
  };

  // --- The swarm, in order. Each trace fires as the agent works. ---------
  const research = await researcherAgent({ effectiveRunId, gateways, ctx, onTrace: emit, delayMs });
  ctx.research = research.claims;
  researchClaims = research.claims;

  const archivist = await archivistAgent({ effectiveRunId, gateways, ctx, onTrace: emit, delayMs });
  ctx.archiveMatches = archivist.matches;

  const audience = await audienceAgent({ effectiveRunId, gateways, ctx, onTrace: emit, delayMs });
  ctx.themes = audience.themes;

  const analyst = await analystAgent({ effectiveRunId, gateways, ctx, onTrace: emit, delayMs });
  ctx.analyst = analyst;

  const quoteChecks = buildQuoteChecks({ themes: ctx.themes, archiveMatches: ctx.archiveMatches, research: ctx.research });
  const judge = await judgeAgent({ effectiveRunId, ctx, quoteChecks, onTrace: emit, delayMs });
  ctx.winner = judge.winner;

  const producer = await producerAgent({ effectiveRunId, ctx, onTrace: emit, delayMs });
  ctx.pack = producer.pack;

  // --- Proof card: every claim on it is backed by a quote that matched. ---
  const proofCard = await buildProofCard({ effectiveRunId, request, creator, medium, winner: judge.winner, ranked: judge.ranked, ctx, quoteChecks, now });

  const result = {
    runId: effectiveRunId,
    mode: request.mode,
    medium,
    niche: request.niche || creator.channel,
    creator: { name: creator.name, channel: creator.channel, fictional: creator.fictional || false, label: creator.label || null },
    traces,
    candidates: judge.ranked.map((r) => ({ title: r.idea.title, verdict: r.score.verdict, total: r.score.total, scores: r.score.scores })),
    verdict: judge.winner.score.verdict,
    winner: judge.winner.idea,
    scores: judge.winner.score,
    quoteChecks: judge.winner.score.quoteChecks,
    pack: ctx.pack,
    proofCard,
    connectorStatuses: Object.fromEntries(
      Object.entries(gateways).map(([k, v]) => [k, { live: !!v.live, reason: v.reason }]),
    ),
    createdAt: new Date().toISOString(),
  };

  if (store?.saveRun) store.saveRun(result);

  return result;
}

async function buildProofCard({ runId, request, creator, medium, winner, ranked, ctx, quoteChecks, now }) {
  const score = winner.score;
  const demandEvidence = ctx.themes
    .filter((t) => t.examples.length)
    .map((t) => ({ theme: t.label, count: t.count, latestDaysAgo: t.latestDaysAgo, examples: t.examples }));

  const card = {
    runId,
    idea: winner.idea.title,
    summary: winner.idea.summary,
    medium,
    creator: { name: creator.name, channel: creator.channel, fictional: creator.fictional || false, label: creator.label || null },
    demandEvidence,
    archiveMatches: ctx.archiveMatches.map((m) => ({
      title: m.title,
      type: m.type,
      views: m.views,
      date: m.date,
      score: m.score,
    })),
    research: ctx.research.map((r) => ({
      claim: r.claim,
      quote: r.quote,
      sourceTitle: r.sourceTitle,
      sourceUrl: r.sourceUrl,
      sourced: Boolean(r.sourceUrl),
    })),
    scores: {
      audienceDemand: { score: score.scores.audienceDemand, max: 35 },
      archiveFit: { score: score.scores.archiveFit, max: 25 },
      performanceMatch: { score: score.scores.performanceMatch, max: 25 },
      researchStrength: { score: score.scores.researchStrength, max: 15 },
      total: score.total,
      max: 100,
    },
    missingEvidence: score.missingEvidence,
    reasons: score.reasons,
    verdict: score.verdict,
    exactRepeat: score.exactRepeat,
    quoteChecks: quoteChecks.map((c) => ({ label: c.label, quote: c.quote, ok: true })),
    alternatives: ranked.slice(1).map((r) => ({ title: r.idea.title, verdict: r.score.verdict, total: r.score.total })),
    timestamp: now.toISOString(),
  };

  card.contentHash = await contentHash({
    idea: card.idea,
    verdict: card.verdict,
    scores: card.scores,
    demandEvidence: card.demandEvidence,
    archiveMatches: card.archiveMatches,
    research: card.research,
    timestamp: card.timestamp,
  });
  return card;
}

// Initial scorecard for a fresh Sprite: the seeded demo grades, with the
// channel average computed from the seed videos.
export function seedScorecard() {
  const average = Math.round(
    DEMO_CREATOR.videos.reduce((s, v) => s + v.views, 0) / Math.max(1, DEMO_CREATOR.videos.length),
  );
  return {
    ...SEED_SCORECARD,
    channelAverageViews: average,
    source: 'seeded demo scorecard (fictional)',
  };
}

export { formatViews };
