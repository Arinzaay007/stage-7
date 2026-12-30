// The swarm — seven agents, each with one job.
//
// Every agent returns its output and writes a trace to shared memory:
// inputs summary, which connector was called, the route, a result summary and
// a timestamp. Traces carry an honest status:
//   live      a Sprites connector gateway answered
//   fallback  the gateway was offline and we used a labelled local path
//   seed      the demo preset's fictional data (never presented as live data)
//   local     deterministic local computation, no connector involved

import { buildThemes } from './themes.js';
import { scoreIdea } from './judge.js';
import { overlapRatio, keywordList, formatViews } from './text.js';
import { callGateway } from './gateways.js';
import { buildPack } from './packs.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Crew stage names — the crew's public identity on the studio wall. The
// internal agent names stay for the engine and tests; `stage` is the name
// the control room shows. THE TRANSLATOR leads; the seven-agent producer
// crew supports underneath.
export const STAGE_NAMES = {
  Researcher: 'THE SCOUT',
  Archivist: 'THE MEMORY',
  Audience: 'THE CROWD',
  Analyst: 'THE SCOREKEEPER',
  Judge: 'THE JUDGE',
  Producer: 'THE PACK MAKER',
  Grader: 'THE VOICE',
  Translator: 'THE TRANSLATOR',
};

function makeTrace(runId, agent, job, fields) {
  return {
    runId,
    agent,
    stage: STAGE_NAMES[agent] || agent,
    job,
    timestamp: new Date().toISOString(),
    ...fields,
  };
}

/**
 * Researcher — Tavily live research, every claim quoted with a source link.
 * No source = the claim is dropped. Never invents a source.
 */
export async function researcherAgent({ runId, gateways, ctx, onTrace, delayMs = 140 }) {
  const job = 'live niche research — sourced claims with verbatim quotes + URLs';

  if (ctx.preset) {
    await wait(delayMs);
    const claims = ctx.seedResearch;
    onTrace(makeTrace(runId, 'Researcher', job, {
      connector: 'tavily',
      route: 'seed:demo-research-corpus',
      status: 'seed',
      label: 'Demo preset: seeded research corpus (fictional). Tavily gateway not called.',
      inputsSummary: `niche: "${ctx.creator.channel}"`,
      resultSummary: `${claims.length} seeded claims, each with a source link`,
    }));
    return { claims, status: 'seed' };
  }

  await wait(delayMs);
  const gw = gateways.tavily;
  if (gw?.live) {
    const res = await callGateway(gw, '/search', {
      body: { query: `${ctx.niche} trends and what viewers want`, max_results: 5 },
    });
    if (res.ok) {
      const results = res.data?.results || [];
      const claims = results.map((r) => ({
        claim: r.title || r.content || '',
        quote: r.content || r.title || '',
        sourceTitle: r.title || 'Tavily result',
        sourceSnippet: r.content || r.title || '',
        sourceUrl: r.url || null,
      })).filter((c) => c.sourceUrl);
      onTrace(makeTrace(runId, 'Researcher', job, {
        connector: 'tavily',
        route: 'POST /search (Tavily)',
        status: 'live',
        label: 'Tavily gateway answered — live research claims',
        inputsSummary: `query: "${ctx.niche} trends and what viewers want"`,
        resultSummary: `${claims.length} claim(s) returned with source links`,
      }));
      return { claims, status: 'live' };
    }
  }

  // Honest fallback: local keyword scan. Claims are cut from the creator's
  // own input, carry no source URL, and are therefore dropped from scoring —
  // no source, no claim. Labelled as fallback in the UI and the trace.
  const haystack = [ctx.niche, ...ctx.videos.map((v) => v.title), ...ctx.comments.map((c) => c.text)].join('\n');
  const nicheWords = keywordList(ctx.niche || '');
  const sentences = haystack.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 15);
  const claims = [];
  for (const s of sentences) {
    if (nicheWords.some((w) => s.toLowerCase().includes(w))) {
      claims.push({ claim: s, quote: s, sourceTitle: null, sourceSnippet: haystack, sourceUrl: null });
    }
    if (claims.length >= 5) break;
  }
  onTrace(makeTrace(runId, 'Researcher', job, {
    connector: 'tavily',
    route: 'local:keyword-scan',
    status: 'fallback',
    label: `Tavily gateway offline (${gw?.reason || 'not configured'}) — local keyword scan, no sources`,
    inputsSummary: `niche: "${ctx.niche}"`,
    resultSummary: `${claims.length} unsourced sentence(s) extracted; dropped from scoring without a source link`,
  }));
  return { claims, status: 'fallback' };
}

/**
 * Archivist — Pinecone hybrid search over the creator's archive; Box for
 * source files. Falls back to local keyword similarity, labelled.
 */
export async function archivistAgent({ runId, gateways, ctx, onTrace, delayMs = 140 }) {
  const job = 'archive search — past work, scripts, comments, performance';

  if (ctx.preset) {
    await wait(delayMs);
    const matches = ctx.creator.videos
      .map((v) => ({
        title: v.title,
        type: 'video',
        views: v.views,
        date: v.date,
        topic: v.topic,
        score: overlapRatio(ctx.queryTitle, v.title + ' ' + (v.topic || '')),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    onTrace(makeTrace(runId, 'Archivist', job, {
      connector: 'pinecone',
      route: 'seed:demo-archive',
      status: 'seed',
      label: 'Demo preset: seeded demo archive (fictional). Pinecone gateway not called.',
      inputsSummary: `query: "${ctx.queryTitle}"`,
      resultSummary: `${matches.length} archive matches from the seeded creator archive`,
    }));
    return { matches, status: 'seed' };
  }

  await wait(delayMs);
  const gw = gateways.pinecone;
  if (gw?.live) {
    const index = 'creator-archive';
    const headers = { 'X-Pinecone-API-Version': '2025-04' };
    const past = (ctx.creator?.videos || ctx.videos || []).slice(0, 20);
    const passage = await callGateway(gw, '/embed', {
      method: 'POST',
      headers,
      body: {
        model: 'multilingual-e5-large',
        parameters: { input_type: 'passage' },
        inputs: past.map((v) => ({ text: v.title + ' (' + (v.views || 0) + ' views)' })),
      },
    });
    const passageVectors = passage.data?.data || passage.data?.embeddings || [];
    if (passage.ok && passageVectors.length) {
      await callGateway(gw, '/indexes/creator-archive/vectors/upsert', {
        method: 'POST',
        headers,
        body: {
          namespace: 'default',
          vectors: past
            .map((v, i) => ({
              id: 'title-' + v.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              values: passageVectors[i]?.values || passageVectors[i]?.embedding,
              metadata: { title: v.title, views: v.views || 0, type: 'video' },
            }))
            .filter((v) => v.values),
        },
      });
    }
    const queryEmbed = await callGateway(gw, '/embed', {
      method: 'POST',
      headers,
      body: {
        model: 'multilingual-e5-large',
        parameters: { input_type: 'query' },
        inputs: [{ text: ctx.queryTitle }],
      },
    });
    const queryVectors = queryEmbed.data?.data || queryEmbed.data?.embeddings || [];
    const vector = queryVectors[0]?.values || queryVectors[0]?.embedding;
    const res = vector
      ? await callGateway(gw, '/indexes/creator-archive/query', {
          method: 'POST',
          headers,
          body: { vector, topK: 5, namespace: 'default', includeMetadata: true },
        })
      : { ok: false };
    if (res.ok) {
      const matches = (res.data?.matches || []).map((m) => ({
        title: m.metadata?.title || m.metadata?.text || m.id,
        type: m.metadata?.type || 'archive',
        views: m.metadata?.views ?? null,
        date: m.metadata?.date || null,
        topic: m.metadata?.topic || null,
        score: m.score ?? null,
      }));
      onTrace(makeTrace(runId, 'Archivist', job, {
        connector: 'pinecone',
        route: 'POST /embed + POST /indexes/creator-archive/query',
        status: 'live',
        label: 'Pinecone live — archive embedded, upserted, searched by meaning',
        inputsSummary: `query: "${ctx.queryTitle}", index: ${ctx.pineconeIndex || 'creator-archive'}`,
        resultSummary: `${matches.length} match(es) from Pinecone`,
      }));
      return { matches, status: 'live' };
    }
  }

  // Honest fallback: local similarity over the creator's own provided titles.
  const matches = ctx.videos
    .map((v) => ({
      title: v.title,
      type: 'video',
      views: v.views,
      date: v.date || null,
      topic: v.topic || null,
      score: overlapRatio(ctx.queryTitle, v.title),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  onTrace(makeTrace(runId, 'Archivist', job, {
    connector: 'pinecone',
    route: 'local:keyword-similarity',
    status: 'fallback',
    label: `Pinecone gateway offline (${gw?.reason || 'not configured'}) — local keyword similarity over provided titles`,
    inputsSummary: `query: "${ctx.queryTitle}", ${ctx.videos.length} provided titles`,
    resultSummary: `${matches.length} local match(es), best ${(matches[0]?.score * 100).toFixed(0)}% overlap`,
  }));
  return { matches, status: 'fallback' };
}

/**
 * Audience — demand themes from comments: theme, count, verbatim examples.
 * Pure local computation over the provided comments.
 */
export async function audienceAgent({ runId, gateways, ctx, onTrace, delayMs = 140 }) {
  await wait(delayMs);
  const source = 'provided comments + local clustering';
  const themes = buildThemes(ctx.comments, ctx.now);
  onTrace(makeTrace(runId, 'Audience', jobOf('demand themes from comments'), {
    connector: 'local',
    route: 'local:theme-clustering',
    status: 'local',
    label: 'Comment themes clustered locally from provided comments',
    inputsSummary: `${ctx.comments.length} comment(s)`,
    resultSummary: `${themes.length} demand theme(s): ${themes.map((t) => `${t.label} (${t.count})`).join(', ') || 'none found'}`,
  }));
  return { themes, status: 'local' };
}

function jobOf(text) {
  return text;
}

/**
 * Analyst — performance patterns from the provided numbers: winners and
 * flops by topic, title style, length/format. No platform APIs; it only
 * knows the numbers the creator gave it.
 */
export async function analystAgent({ runId, gateways, ctx, onTrace, delayMs = 140 }) {
  await wait(delayMs);
  const videos = ctx.videos;
  const average = videos.length ? Math.round(videos.reduce((s, v) => s + (v.views || 0), 0) / videos.length) : 0;
  const winners = videos.filter((v) => (v.views || 0) >= average);
  const flops = videos.filter((v) => (v.views || 0) < average);

  const topicsByWinner = groupBy(winners, (v) => v.topic || 'uncategorised');
  const topicsByFlop = groupBy(flops, (v) => v.topic || 'uncategorised');
  const patterns = [];
  for (const [topic, items] of topicsByWinner.entries()) {
    if (items.length >= 2) patterns.push(`Winners cluster on "${topic}" — ${items.length} video(s), average ${formatViews(avg(items))} views.`);
  }
  for (const [topic, items] of topicsByFlop.entries()) {
    if (items.length >= 2) patterns.push(`Flops cluster on "${topic}" — ${items.length} video(s), average ${formatViews(avg(items))} views.`);
  }
  if (!patterns.length && videos.length) {
    patterns.push(`No repeat topic clusters yet: ${winners.length} winner(s) and ${flops.length} flop(s) around an average of ${formatViews(average)} views.`);
  }

  onTrace(makeTrace(runId, 'Analyst', 'performance patterns from provided numbers', {
    connector: 'local',
    route: 'local:performance-analysis',
    status: 'local',
    label: 'Deterministic pattern analysis of the provided view counts',
    inputsSummary: `${videos.length} video(s), average ${formatViews(average)} views`,
    resultSummary: `${winners.length} winner(s) / ${flops.length} flop(s); ${patterns.length} pattern statement(s)`,
  }));
  return { winners: winners.map((v) => v.title), flops: flops.map((v) => v.title), averageViews: average, patterns, status: 'local' };
}

function groupBy(items, keyFn) {
  const m = new Map();
  for (const item of items) {
    const k = keyFn(item);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(item);
  }
  return m;
}

function avg(items) {
  return items.reduce((s, v) => s + (v.views || 0), 0) / Math.max(1, items.length);
}

/**
 * Judge — deterministic scoring code. AI never stamps; this code does.
 * Scores every candidate and picks the top one.
 */
export async function judgeAgent({ runId, ctx, quoteChecks, onTrace, delayMs = 140 }) {
  await wait(delayMs);
  const scored = ctx.candidates.map((idea) => ({
    idea,
    score: scoreIdea({
      idea,
      themes: ctx.themes,
      archive: ctx.creator,
      performance: ctx.analyst ? { winners: ctx.analyst.winners, flops: ctx.analyst.flops } : null,
      research: ctx.research,
      quoteChecks,
    }),
  }));
  const ranked = [...scored].sort((a, b) => b.score.total - a.score.total);
  const winner = ranked[0];
  onTrace(makeTrace(runId, 'Judge', 'deterministic scoring — MAKE / KILL / NO VERDICT', {
    connector: 'local (deterministic code)',
    route: 'judge:score-idea',
    status: 'local',
    label: 'Deterministic scoring code stamps every candidate; AI never stamps',
    inputsSummary: `${ctx.candidates.length} candidate(s), ${ctx.themes.length} theme(s), ${quoteChecks.length} quote check(s)`,
    resultSummary: `Top candidate: "${winner.idea.title}" → ${winner.score.verdict} at ${winner.score.total}/100`,
  }));
  return { ranked, winner, status: 'local' };
}

/**
 * Producer — builds the production pack for the chosen medium from the
 * evidence the swarm gathered.
 */
export async function producerAgent({ runId, ctx, onTrace, delayMs = 140 }) {
  await wait(delayMs);
  const pack = buildPack(ctx.medium, {
    idea: ctx.winner.idea,
    judge: ctx.winner.score,
    themes: ctx.themes,
    research: ctx.research,
    analyst: ctx.analyst,
    archive: ctx.creator,
  });
  onTrace(makeTrace(runId, 'Producer', `production pack for ${ctx.medium}`, {
    connector: 'local',
    route: `packs:${ctx.medium}`,
    status: 'local',
    label: `Deterministic ${ctx.medium} pack built from the swarm's evidence`,
    inputsSummary: `medium: ${ctx.medium}, verdict: ${ctx.winner.score.verdict}`,
    resultSummary: `${Object.keys(pack).length} pack section(s) assembled`,
  }));
  return { pack, status: 'local' };
}

/**
 * Grader — prediction vs reality, hit/miss, lesson to memory.
 * Runs when a creator enters real performance after publishing.
 */
export async function graderAgent({ runId, ctx, grade, store, onTrace, delayMs = 140 }) {
  await wait(delayMs);
  onTrace(makeTrace(runId, 'Grader', 'prediction vs reality — hit/miss + lesson', {
    connector: 'local',
    route: 'grader:grade-prediction',
    status: 'local',
    label: 'Deterministic grader compares the prediction to the real numbers',
    inputsSummary: `prediction: "${grade.prediction.title}", actual: ${formatViews(grade.actual.views)} views`,
    resultSummary: `${grade.graded.hit ? 'HIT' : 'MISS'} — lesson written to memory`,
  }));
  return { graded: grade.graded, status: 'local' };
}
