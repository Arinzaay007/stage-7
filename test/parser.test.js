// Input parsing for Live mode: paste text, .txt, and .csv shapes.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseCreatorInput, parseCreatorCsv } from '../public/engine/parser.js';

const paste = `
niche: faceless finance automation

comment: Please do a budget breakdown step by step
comment: Automation setup video when?

I Automated My Whole Budget in a Weekend — 312,000 views
5 Spreadsheet Shortcuts That Save Me an Hour a Day — 289000
The Lazy Budget Method, 187k
How I Track Every Expense — 241000 views @2026-10-30
`;

test('paste text parses niche, comments and titled videos with views', () => {
  const res = parseCreatorInput(paste);
  assert.equal(res.errors.length, 0);
  assert.equal(res.niche, 'faceless finance automation');
  assert.equal(res.comments.length, 2);
  assert.equal(res.videos.length, 4);
  assert.equal(res.videos[0].title, 'I Automated My Whole Budget in a Weekend');
  assert.equal(res.videos[0].views, 312000);
  assert.equal(res.videos[1].views, 289000);
  assert.equal(res.videos[2].views, 187000, 'k suffix parsed');
  assert.equal(res.videos[3].title, 'How I Track Every Expense');
  assert.equal(res.videos[3].date, '2026-10-30');
  assert.equal(res.parsedSummary.videoCount, 4);
  assert.equal(res.parsedSummary.commentCount, 2);
});

test('unstructured text warns about the first line becoming the niche, and still errors on missing videos', () => {
  const res = parseCreatorInput('just some random text here\nand another line');
  assert.ok(res.warnings.some((w) => w.includes('niche')), 'first line is flagged as the niche guess');
  assert.ok(res.errors.some((e) => e.includes('past videos')));
});

test('structured input without a niche line errors on the missing niche', () => {
  const res = parseCreatorInput('comment: please make this\nSome Title — 1000 views');
  assert.ok(res.errors.some((e) => e.includes('niche')));
});

test('no comments is a warning, not an error', () => {
  const res = parseCreatorInput('niche: stuff\nA Title — 1000 views');
  assert.equal(res.errors.length, 0);
  assert.ok(res.warnings.some((w) => w.includes('comments')));
});

test('CSV with a header row parses into videos and comments', () => {
  const csv = `niche,title,views,date,comment
faceless finance automation,I Automated My Whole Budget in a Weekend,312000,2026-11-28,
,5 Spreadsheet Shortcuts,289000,2026-11-14,
,"Best Free Tools, Automated",96000,2026-12-05,more automation please
,,,,another comment here
`;
  const res = parseCreatorCsv(csv);
  assert.equal(res.errors.length, 0);
  assert.equal(res.niche, 'faceless finance automation');
  assert.equal(res.videos.length, 3);
  assert.equal(res.videos[2].title, 'Best Free Tools, Automated', 'quoted CSV comma handled');
  assert.equal(res.comments.length, 2);
});

test('CSV missing a niche reports an error but still parses videos', () => {
  const res = parseCreatorCsv('title,views\nSome Title,12000');
  assert.ok(res.errors.some((e) => e.includes('niche')));
  assert.equal(res.videos.length, 1);
});

test('an empty paste produces clear errors, not a crash', () => {
  const res = parseCreatorInput('');
  assert.ok(res.errors.length >= 2);
});
