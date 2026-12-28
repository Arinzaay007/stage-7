// Scorecard persistence: memory must survive a restart. On the Sprite that
// means the file-backed store; this test proves a brand-new store instance
// reads what an earlier instance wrote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createFileStore } from '../src/fileStore.js';
import { gradePrediction, summarizeScorecard } from '../public/engine/grader.js';
import { seedScorecard } from '../public/engine/swarm.js';

test('the scorecard survives a restart via the file store', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backstage-test-'));
  try {
    // First "boot": seed the scorecard and grade a prediction.
    const store1 = createFileStore(dir);
    store1.saveScorecard(seedScorecard());
    const graded = gradePrediction(
      { id: 'x1', title: 'Test Title', verdict: 'MAKE', createdAt: '2026-12-28T00:00:00.000Z' },
      { views: 250000, outcome: 'as_predicted' },
    );
    const sc1 = store1.getScorecard();
    sc1.predictions.push({ id: 'x1', title: 'Test Title', verdict: 'MAKE', graded: true, ...graded });
    store1.saveScorecard(sc1);
    store1.appendTrace({ runId: 'r1', agent: 'Judge', resultSummary: 'x' });

    // "Restart": a completely fresh store instance over the same directory.
    const store2 = createFileStore(dir);
    const sc2 = store2.getScorecard();
    assert.ok(sc2, 'scorecard file is read back after restart');
    assert.ok(sc2.predictions.some((p) => p.id === 'x1'), 'the graded prediction survived');
    assert.ok(sc2.predictions.some((p) => p.id === 'seed-p1'), 'the seeded demo grades survived');
    assert.equal(sc2.channelAverageViews, seedScorecard().channelAverageViews);
    const traces = store2.getTraces('r1');
    assert.equal(traces.length, 1);
    assert.equal(traces[0].agent, 'Judge');

    const summary = summarizeScorecard(sc2);
    assert.ok(summary.gradedCount >= 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
