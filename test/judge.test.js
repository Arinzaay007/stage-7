// Judge scoring: thresholds, component maths, missing evidence, repeats.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { scoreIdea, THRESHOLDS } from '../public/engine/judge.js';

const themes = [
  { theme: 'automation', label: 'Automation', count: 3, latestDaysAgo: 6, examples: ['automation deep dives please'] },
  { theme: 'budgeting', label: 'Budgeting', count: 2, latestDaysAgo: 9, examples: ['budget breakdown please'] },
];

const archive = {
  topics: ['automation tools', 'budgeting'],
  videos: [
    { title: 'I Automated My Whole Budget in a Weekend', views: 300000, date: '2026-11-28', topic: 'automation tools' },
    { title: 'The Lazy Budget Method', views: 180000, date: '2026-09-30', topic: 'budgeting' },
  ],
};

const research = [
  { claim: 'c1', quote: 'Automation tooling is growing', sourceUrl: 'https://x.test/1', sourceSnippet: 'Automation tooling is growing fast.' },
];

const baseQuoteChecks = [
  { label: 'Audience · Automation', quote: 'automation deep dives please', source: 'automation deep dives please' },
  { label: 'Audience · Budgeting', quote: 'budget breakdown please', source: 'budget breakdown please' },
  { label: 'Archive', quote: 'I Automated My Whole Budget in a Weekend', source: 'I Automated My Whole Budget in a Weekend' },
  { label: 'Research', quote: 'Automation tooling is growing', source: 'Automation tooling is growing fast.' },
];

test('a fully-evidenced idea clears the MAKE threshold', () => {
  const res = scoreIdea({
    idea: { title: 'I Automated My Whole Budget Setup in 7 Days' },
    themes,
    archive,
    performance: { winners: ['I Automated My Whole Budget in a Weekend', 'The Lazy Budget Method'], flops: ['Best Free Tools for Automating Your Money'] },
    research,
    quoteChecks: baseQuoteChecks,
  });
  assert.equal(res.verdict, 'MAKE');
  assert.ok(res.total >= THRESHOLDS.MAKE);
  assert.equal(res.scores.audienceDemand, 25, 'two matching themes + recent recency = 25');
  assert.ok(res.scores.archiveFit > 0);
  assert.ok(res.scores.performanceMatch > 0);
  assert.equal(res.scores.researchStrength, 3, 'one valid sourced claim = 3 points');
  assert.equal(res.missingEvidence.length, 0);
});

test('KILL for an idea with no supporting evidence at all', () => {
  const res = scoreIdea({
    idea: { title: 'Best Mechanical Keyboards of 2027' },
    themes: [],
    archive: { topics: ['automation tools'], videos: [] },
    performance: { winners: ['I Automated My Whole Budget in a Weekend'], flops: ['Best Free Tools for Automating Your Money'] },
    research: [],
    quoteChecks: [],
  });
  assert.equal(res.verdict, 'KILL');
  assert.ok(res.total <= THRESHOLDS.KILL);
  assert.ok(res.missingEvidence.some((m) => m.includes('demand')));
  assert.ok(res.missingEvidence.some((m) => m.includes('research')));
});

test('an exact repeat of a past title eats the archive-fit penalty', () => {
  const res = scoreIdea({
    idea: { title: 'I Automated My Whole Budget in a Weekend' },
    themes,
    archive,
    performance: { winners: ['I Automated My Whole Budget in a Weekend', 'The Lazy Budget Method'], flops: ['Best Free Tools for Automating Your Money'] },
    research,
    quoteChecks: baseQuoteChecks,
  });
  assert.equal(res.exactRepeat, true);
  assert.equal(res.scores.archiveFit, 0, '7*2=14 minus the 15-point repeat penalty floors at 0');
  assert.ok(res.missingEvidence.some((m) => m.includes('repeat')));
});

test('NO VERDICT names the missing evidence between thresholds', () => {
  // Strong demand + research, but no archive and no performance data: the
  // score sits between the thresholds and the missing pieces are named.
  const manyThemes = Array.from({ length: 4 }, (_, i) => ({
    theme: `theme${i}`,
    label: `Theme ${i}`,
    count: 3,
    latestDaysAgo: 5,
    examples: [`quote ${i}`],
    keywords: 'automation budget setup process',
  }));
  const manyResearch = Array.from({ length: 5 }, (_, i) => ({
    claim: `c${i}`,
    quote: `Automation tooling is growing ${i}`,
    sourceUrl: `https://x.test/${i}`,
    sourceSnippet: `Automation tooling is growing ${i}.`,
  }));
  const checks = [
    ...manyThemes.map((t) => ({ label: t.label, quote: `quote ${t.theme.slice(-1)}`, source: `quote ${t.theme.slice(-1)}` })),
    ...manyResearch.map((r) => ({ label: `r${r.claim}`, quote: r.quote, source: r.sourceSnippet })),
  ];
  const res = scoreIdea({
    idea: { title: 'Automation Budget Setup Process Deep Dive' },
    themes: manyThemes,
    archive: null,
    performance: null,
    research: manyResearch,
    quoteChecks: checks,
  });
  assert.equal(res.verdict, 'NO VERDICT');
  assert.ok(res.total > 40 && res.total < 65);
  assert.ok(res.missingEvidence.some((m) => m.includes('archive')));
  assert.ok(res.missingEvidence.some((m) => m.includes('performance')));
});

test('component caps hold: demand max 35, archive max 25, performance max 25, research max 15', () => {
  const manyThemes = Array.from({ length: 8 }, (_, i) => ({ theme: `t${i}`, label: `T${i}`, count: 5, latestDaysAgo: 1, examples: ['x'], keywords: 'hot topic words' }));
  const res = scoreIdea({
    idea: { title: 'hot topic words automation budget' },
    themes: manyThemes,
    archive: { topics: ['hot', 'topic', 'words', 'automation', 'budget', 'extra', 'more', 'things'], videos: [] },
    performance: { winners: ['automation budget hot topic words extra more things'], flops: ['zebra xylophone'] },
    research: Array.from({ length: 8 }, (_, i) => ({ claim: `c${i}`, quote: 'valid quote', sourceUrl: `https://x.test/${i}`, sourceSnippet: 'valid quote' })),
    quoteChecks: [{ label: 'r', quote: 'valid quote', source: 'valid quote' }],
  });
  assert.equal(res.scores.audienceDemand, 35);
  assert.equal(res.scores.archiveFit, 25);
  assert.equal(res.scores.performanceMatch, 25);
  assert.equal(res.scores.researchStrength, 15);
  assert.equal(res.total, 100);
});

test('unsourced research claims are dropped from research strength', () => {
  const res = scoreIdea({
    idea: { title: 'I Automated My Whole Budget Setup in 7 Days' },
    themes,
    archive,
    performance: { winners: ['I Automated My Whole Budget in a Weekend'], flops: [] },
    research: [{ claim: 'c', quote: 'no source here', sourceUrl: null, sourceSnippet: 'no source here' }],
    quoteChecks: baseQuoteChecks,
  });
  assert.equal(res.scores.researchStrength, 0, 'no source URL = the claim is dropped');
  assert.ok(res.missingEvidence.some((m) => m.includes('research')));
});
