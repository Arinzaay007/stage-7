// Grader: prediction vs reality, hit/miss, lessons, scorecard maths.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gradePrediction, summarizeScorecard, GRADE_OUTCOMES } from '../public/engine/grader.js';

const prediction = {
  id: 'p1',
  title: 'The Lazy Budget Method: 20 Minutes a Month',
  verdict: 'MAKE',
  predictedNote: 'expected to beat the channel average',
  createdAt: '2026-09-20T10:00:00.000Z',
};

test('an outcome that honours the prediction is a hit, with a lesson', () => {
  const graded = gradePrediction(prediction, { views: 187000, outcome: GRADE_OUTCOMES.AS_PREDICTED });
  assert.equal(graded.hit, true);
  assert.equal(graded.outcome, 'as_predicted');
  assert.match(graded.lesson, /187K views/);
  assert.match(graded.lesson, /MAKE/);
});

test('beating the prediction is also a hit', () => {
  const graded = gradePrediction(prediction, { views: 400000, outcome: GRADE_OUTCOMES.BEAT });
  assert.equal(graded.hit, true);
});

test('missing the prediction is a miss, and the lesson says so', () => {
  const graded = gradePrediction(prediction, { views: 60000, outcome: GRADE_OUTCOMES.MISS });
  assert.equal(graded.hit, false);
  assert.match(graded.lesson, /missed/);
});

test('grade records carry the timestamp and stay deterministic', () => {
  const now = new Date('2026-12-28T12:00:00.000Z');
  const a = gradePrediction(prediction, { views: 100000, outcome: GRADE_OUTCOMES.MISS }, now);
  const b = gradePrediction(prediction, { views: 100000, outcome: GRADE_OUTCOMES.MISS }, now);
  assert.equal(a.lesson, b.lesson);
  assert.equal(a.gradedAt, '2026-12-28T12:00:00.000Z');
});

test('scorecard summary counts predictions, graded, hits and hit rate', () => {
  const sc = {
    predictions: [
      { id: '1', graded: true, hit: true },
      { id: '2', graded: true, hit: false },
      { id: '3', graded: true, hit: true },
      { id: '4', graded: false },
    ],
  };
  const summary = summarizeScorecard(sc);
  assert.equal(summary.totalPredictions, 4);
  assert.equal(summary.gradedCount, 3);
  assert.equal(summary.hitCount, 2);
  assert.equal(summary.hitRate, 2 / 3);
  assert.equal(summary.pendingCount, 1);
});

test('an empty scorecard reports a zero hit rate, not a crash', () => {
  assert.equal(summarizeScorecard({}).hitRate, 0);
  assert.equal(summarizeScorecard(undefined).totalPredictions, 0);
});
