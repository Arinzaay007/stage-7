// The Judge — deterministic scoring code. AI never stamps; this code does.
//
// Scoring contract (documented in the README and mirrored by the tests):
//   total = audienceDemand + archiveFit + performanceMatch + researchStrength
//
//   Audience demand  (0-35): 6 points per matching demand theme, plus a
//                             recency bonus of 13 if the newest matching
//                             comment is <= 14 days old, 7 if <= 60 days.
//                             Capped at 35.
//   Archive fit      (0-25): 7 points per creator topic cluster the idea
//                             touches, minus a 15-point penalty if the idea
//                             repeats a past title exactly. Floored at 0.
//   Performance match(0-25): 25 * (winnerSim - flopSim + 0.5), clamped to
//                             0..25. winnerSim/flopSim are keyword-overlap
//                             fractions between the idea and past winners /
//                             flops. A neutral idea (no overlap either way)
//                             lands near the middle of the component.
//   Research strength(0-15): 3 points per valid sourced claim (valid =
//                             verbatim quote AND a source URL). No source
//                             = the claim is dropped. Zero claims = 0.
//
// Verdict: MAKE >= 65, KILL <= 40, anything between = NO VERDICT with the
// missing evidence named. Any quote that fails its word-for-word check
// forces NO VERDICT regardless of the score.

import { overlapRatio, clamp, stemSet } from './text.js';
import { validateQuotes, quoteMatches } from './quotes.js';

export const THRESHOLDS = { MAKE: 65, KILL: 40 };

export const VERDICTS = { MAKE: 'MAKE', KILL: 'KILL', NO_VERDICT: 'NO VERDICT' };

// Normalized title equality (case + whitespace insensitive).
function titlesEqual(a, b) {
  return normalizeTitle(a) === normalizeTitle(b);
}

function normalizeTitle(t) {
  return String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function pastTitles(archive) {
  return (archive?.videos || []).map((v) => v.title || '');
}

function isExactRepeat(ideaTitle, archive) {
  return pastTitles(archive).some((t) => titlesEqual(ideaTitle, t));
}

/**
 * Score one candidate idea.
 *
 * inputs:
 *   idea        { title, summary }
 *   themes      demand themes: [{ theme, count, latestDaysAgo, examples: [quotes] }]
 *   archive     { videos: [{ title, views, date, topic }], topics: [names] }
 *   performance { winners: [titles], flops: [titles] } or null
 *   research    [{ claim, quote, sourceUrl, sourceSnippet }]
 *   quoteChecks pre-built checks (label/quote/source); built by the swarm,
 *                but the Judge validates them itself so nothing can sneak past.
 */
export function scoreIdea({ idea, themes = [], archive = null, performance = null, research = [], quoteChecks = [] }) {
  const reasons = [];
  const missingEvidence = [];
  const quoteCheckResult = validateQuotes(quoteChecks);
  // Stemmed idea words — every comparison in this function happens on roots,
  // so "automated" and "automation" count as the same word.
  const ideaStems = [...stemSet(idea?.title || '')];

  // --- Quote gate: the strictest rule in the system. ---------------------
  // Any quote that does not match its source word-for-word: NO VERDICT, no
  // matter how strong the rest of the evidence is.
  if (!quoteCheckResult.ok) {
    return {
      scores: { audienceDemand: 0, archiveFit: 0, performanceMatch: 0, researchStrength: 0 },
      total: 0,
      verdict: VERDICTS.NO_VERDICT,
      missingEvidence: ['quote integrity'],
      reasons: [
        ...quoteCheckResult.failures.map(
          (f) => `${f.label}: "${f.quote}" — ${f.reason}`,
        ),
        'A quote failed its word-for-word check, so the Judge refuses to guess.',
      ],
      quoteChecks: quoteChecks.map((c) => ({ label: c.label, quote: c.quote, ok: quoteMatches(c.quote, c.source) })),
      exactRepeat: false,
    };
  }

  // --- Audience demand (0-35) ------------------------------------------
  const matchingThemes = themes.filter((t) => themeMatchesIdea(t, ideaStems));
  const themeCount = matchingThemes.length;
  const newestDays = matchingThemes.length
    ? Math.min(...matchingThemes.map((t) => t.latestDaysAgo ?? Infinity))
    : Infinity;
  const recency = newestDays <= 14 ? 13 : newestDays <= 60 ? 7 : 0;
  const audienceDemand = clamp(6 * themeCount + recency, 0, 35);
  reasons.push(
    themeCount
      ? `Demand: ${themeCount} theme(s) match (${matchingThemes.map((t) => t.theme).join(', ')}) + recency ${recency}pts → ${audienceDemand}/35`
      : `Demand: no matching comment themes → 0/35`,
  );
  if (themeCount === 0) missingEvidence.push('audience demand (no matching comment themes)');

  // --- Archive fit (0-25) ----------------------------------------------
  const topicMatches = countTopicMatches(ideaStems, archive?.topics || []);
  const archiveBase = clamp(7 * topicMatches, 0, 25);
  const exactRepeat = isExactRepeat(idea?.title, archive);
  const archiveFit = Math.max(0, archiveBase - (exactRepeat ? 15 : 0));
  reasons.push(
    topicMatches
      ? `Archive: touches ${topicMatches} proven topic cluster(s) → ${archiveBase}/25`
      : `Archive: touches none of the creator's proven topics → 0/25`,
  );
  if (exactRepeat) {
    reasons.push(`Archive: exact repeat of an already-published title → -15 penalty`);
    missingEvidence.push('originality (exact repeat of a past title)');
  }
  if (topicMatches === 0) missingEvidence.push('archive fit (no proven topic overlap)');

  // --- Performance match (0-25) ----------------------------------------
  const perf = performance || {};
  let performanceMatch = 0;
  if ((perf.winners?.length || 0) > 0 && (perf.flops?.length || 0) > 0) {
    const winnerSim = overlapRatio(idea?.title || '', perf.winners.join(' '));
    const flopSim = overlapRatio(idea?.title || '', perf.flops.join(' '));
    // The epsilon guards against binary floating-point dropping a point
    // (e.g. 22.5 rounding down to 22).
    performanceMatch = Math.round(clamp(25 * (winnerSim - flopSim + 0.5) + 1e-9, 0, 25));
    reasons.push(
      `Performance: winners ${(winnerSim * 100).toFixed(0)}% vs flops ${(flopSim * 100).toFixed(0)}% overlap → ${performanceMatch}/25`,
    );
  } else {
    reasons.push(`Performance: no past performance numbers provided → 0/25`);
    missingEvidence.push('performance match (no past performance numbers)');
  }

  // --- Research strength (0-15) ----------------------------------------
  const validClaims = research.filter((r) => r.quote && r.sourceUrl && quoteMatches(r.quote, r.sourceSnippet));
  const researchStrength = Math.min(15, 3 * validClaims.length);
  reasons.push(
    validClaims.length
      ? `Research: ${validClaims.length} sourced claim(s) with verbatim quotes → ${researchStrength}/15`
      : `Research: no sourced claims with a verifiable source → 0/15`,
  );
  if (validClaims.length === 0) missingEvidence.push('research strength (no sourced claims with sources)');

  const total = audienceDemand + archiveFit + performanceMatch + researchStrength;
  let verdict;
  if (total >= THRESHOLDS.MAKE) verdict = VERDICTS.MAKE;
  else if (total <= THRESHOLDS.KILL) verdict = VERDICTS.KILL;
  else verdict = VERDICTS.NO_VERDICT;

  if (verdict === VERDICTS.NO_VERDICT && missingEvidence.length === 0) {
    missingEvidence.push('score between thresholds (no single missing item)');
  }

  return {
    scores: { audienceDemand, archiveFit, performanceMatch, researchStrength },
    total,
    verdict,
    missingEvidence,
    reasons,
    quoteChecks: quoteChecks.map((c) => ({ label: c.label, quote: c.quote, ok: true })),
    exactRepeat,
    themeCount,
    topicMatches,
  };
}

function quoteMatchesLocal(quote, source) {
  // Local re-check of claim quotes against their snippets. Whitespace-normalized
  // word-for-word, same rule as quotes.js.
  const q = String(quote || '').replace(/\s+/g, ' ').trim();
  const s = String(source || '').replace(/\s+/g, ' ').trim();
  return q.length > 0 && s.includes(q);
}

function themeMatchesIdea(theme, ideaKeywords) {
  const aliases = stemSet(`${theme.theme} ${theme.keywords || ''}`);
  if (aliases.size === 0) return false;
  for (const w of ideaKeywords) if (aliases.has(w)) return true;
  return false;
}

function countTopicMatches(ideaKeywords, topicNames) {
  let matches = 0;
  for (const topic of topicNames) {
    const topicWords = stemSet(topic);
    if (topicWords.size === 0) continue;
    for (const w of ideaKeywords) if (topicWords.has(w)) { matches += 1; break; }
  }
  return matches;
}
