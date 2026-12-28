// Quote integrity: word-for-word matching, and the rule that a broken quote
// flips the verdict to NO VERDICT.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { quoteMatches, validateQuotes } from '../public/engine/quotes.js';
import { scoreIdea } from '../public/engine/judge.js';

test('a quote must appear word-for-word in its source', () => {
  const source = 'Automating my whole money setup was the best thing I did this year.';
  assert.ok(quoteMatches('Automating my whole money setup', source));
  assert.ok(quoteMatches('my whole money setup', source));
  assert.ok(!quoteMatches('Automating my money setup', source), 'dropping words breaks the match');
  assert.ok(!quoteMatches('Automating my whole money setup now', source), 'adding words breaks the match');
  assert.ok(!quoteMatches('automating my WHOLE money setup', source), 'case changes break the match');
});

test('whitespace-only differences inside the quote still count as verbatim', () => {
  const source = 'step by step please';
  assert.ok(quoteMatches('step   by    step please', source));
});

test('validateQuotes reports every failure with its label', () => {
  const res = validateQuotes([
    { label: 'ok', quote: 'hello world', source: 'say hello world now' },
    { label: 'bad', quote: 'hello wide', source: 'say hello world now' },
  ]);
  assert.equal(res.ok, false);
  assert.equal(res.failures.length, 1);
  assert.equal(res.failures[0].label, 'bad');
});

test('a broken quote forces NO VERDICT even when the score would make it', () => {
  const res = scoreIdea({
    idea: { title: 'I Automated My Whole Budget Setup in 7 Days' },
    themes: [
      { theme: 'automation', label: 'Automation', count: 3, latestDaysAgo: 5, examples: ['some comment quote'] },
      { theme: 'budgeting', label: 'Budgeting', count: 3, latestDaysAgo: 5, examples: ['another comment quote'] },
    ],
    archive: { topics: ['automation tools', 'budgeting'], videos: [{ title: 'Past Winner Title', views: 100000, date: '2026-10-01', topic: 'automation tools' }] },
    performance: { winners: ['Past Winner Title'], flops: ['Past Flop Title'] },
    research: [
      { claim: 'c1', quote: 'automation tooling is growing', sourceUrl: 'https://x.test/1', sourceSnippet: 'Automation tooling is growing fast.' },
      { claim: 'c2', quote: 'faceless channels win', sourceUrl: 'https://x.test/2', sourceSnippet: 'Faceless channels win on process.' },
      { claim: 'c3', quote: 'long-form wins here', sourceUrl: 'https://x.test/3', sourceSnippet: 'Long-form wins here.' },
      { claim: 'c4', quote: 'automated budgeting lifts retention', sourceUrl: 'https://x.test/4', sourceSnippet: 'Automated budgeting lifts retention.' },
      { claim: 'c5', quote: 'viewers reward setups', sourceUrl: 'https://x.test/5', sourceSnippet: 'Viewers reward setups.' },
    ],
    // The research quote was paraphrased — it does NOT match its snippet.
    quoteChecks: [
      { label: 'Audience', quote: 'some comment quote', source: 'some comment quote' },
      { label: 'Archive', quote: 'Past Winner Title', source: 'Past Winner Title' },
      { label: 'Research r1', quote: 'automation tooling is growing', source: 'Automation tooling is growing fast.' },
      { label: 'Research r2', quote: 'faceless channels win on transparent process', source: 'Faceless channels win on process.' },
      { label: 'Research r3', quote: 'long-form wins here', source: 'Long-form wins here.' },
      { label: 'Research r4', quote: 'automated budgeting lifts retention', source: 'Automated budgeting lifts retention.' },
      { label: 'Research r5', quote: 'viewers reward setups', source: 'Viewers reward setups.' },
    ],
  });
  assert.equal(res.verdict, 'NO VERDICT');
  assert.ok(res.missingEvidence.includes('quote integrity'));
  assert.ok(res.reasons.some((r) => r.includes('word-for-word')));
});
