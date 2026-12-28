// The Grader — prediction vs reality.
//
// When a creator publishes, they enter what actually happened. The Grader
// compares that to the Judge's prediction, marks a hit or a miss, and writes
// a plain-language lesson into memory. The producer learns from every upload;
// predictions are scored, not guaranteed.

import { formatViews } from './text.js';

export const GRADE_OUTCOMES = {
  AS_PREDICTED: 'as_predicted',
  BEAT: 'beat',
  MISS: 'miss',
};

export const OUTCOME_LABELS = {
  as_predicted: 'Performed as predicted',
  beat: 'Beat the prediction',
  miss: 'Missed the prediction',
};

/**
 * Grade one prediction against reality.
 *
 * prediction: { id, title, verdict, predictedNote, createdAt }
 * actual:     { views, outcome }  where outcome is one of GRADE_OUTCOMES
 *
 * Returns the graded record including a deterministic lesson sentence.
 */
export function gradePrediction(prediction, actual, now = new Date()) {
  const outcome = actual?.outcome;
  const views = Number(actual?.views) || 0;
  const hit = outcome === GRADE_OUTCOMES.AS_PREDICTED || outcome === GRADE_OUTCOMES.BEAT;

  const verdictWord = prediction.verdict === 'MAKE' ? 'MAKE' : prediction.verdict === 'KILL' ? 'KILL' : 'NO VERDICT';
  const lesson =
    hit
      ? `"${prediction.title}" was stamped ${verdictWord} and it held: ${formatViews(views)} views. Keep leaning into this direction — the evidence that backed the call still applies.`
      : `"${prediction.title}" was stamped ${verdictWord} and it missed: ${formatViews(views)} views. Log why before the next run — the pattern that backed this call did not transfer.`;

  return {
    predictionId: prediction.id,
    title: prediction.title,
    verdict: prediction.verdict,
    predictedNote: prediction.predictedNote || null,
    actualViews: views,
    outcome,
    hit,
    gradedAt: now.toISOString(),
    lesson,
  };
}

/**
 * Scorecard maths. Pure function over the scorecard record so the UI and the
 * API always show the same numbers.
 */
export function summarizeScorecard(scorecard) {
  const predictions = scorecard?.predictions || [];
  const graded = predictions.filter((p) => p.graded);
  const hits = graded.filter((p) => p.hit);
  return {
    totalPredictions: predictions.length,
    gradedCount: graded.length,
    hitCount: hits.length,
    hitRate: graded.length ? hits.length / graded.length : 0,
    pendingCount: predictions.length - graded.length,
  };
}
