// Audience agent support: cluster raw comments into demand themes.
//
// Deterministic keyword clustering. Every example quote is verbatim from the
// comment it came from — the Judge re-checks that later, word-for-word.

import { containsWord, daysAgo } from './text.js';

// Theme dictionary: a theme is a demand signal we know how to spot in
// creator comments. Each theme lists the words that mark it. New niches can
// add themes here without touching the rest of the engine.
export const THEME_KEYWORDS = {
  automation: ['automate', 'automation', 'automating', 'automated', 'setup', 'automate everything'],
  budgeting: ['budget', 'budgeting', 'budgets', 'expense', 'expenses', 'spending', 'spreadsheet', 'spreadsheets', 'money tracking'],
  sideIncome: ['side income', 'side hustle', 'extra cash', 'make money', 'side cash', 'extra income'],
  investing: ['invest', 'investing', 'investment', 'index fund', 'index funds', 'portfolio', 'jargon'],
  creatorWorkflows: ['script', 'scripting', 'scripts', 'faceless', 'face', 'thumbnail', 'thumbnails', 'process', 'editing', 'edit'],
  savingChallenges: ['challenge', 'challenges', 'no-spend', '30 day', '30-day', 'saving challenge'],
};

export const THEME_LABELS = {
  automation: 'Automation & setups',
  budgeting: 'Budgeting & money systems',
  sideIncome: 'Side income',
  investing: 'Investing basics',
  creatorWorkflows: 'Creator workflows (scripts, faceless)',
  savingChallenges: 'Savings challenges',
};

/**
 * Build demand themes from a list of comments.
 * comments: [{ text, date }]
 * Returns: [{ theme, label, count, latestDaysAgo, examples: [verbatim quotes] }]
 * Sorted by count descending, then alphabetically (stable).
 */
export function buildThemes(comments, now = new Date()) {
  const buckets = new Map();

  for (const c of comments || []) {
    const text = String(c.text || '');
    if (!text.trim()) continue;
    for (const theme of Object.keys(THEME_KEYWORDS)) {
      const marks = THEME_KEYWORDS[theme];
      if (marks.some((m) => containsWord(text, m))) {
        if (!buckets.has(theme)) {
          buckets.set(theme, { theme, label: THEME_LABELS[theme] || theme, count: 0, comments: [], latestDaysAgo: Infinity });
        }
        const b = buckets.get(theme);
        b.count += 1;
        b.comments.push(text);
        const d = c.date ? daysAgo(c.date, now) : 0;
        b.latestDaysAgo = Math.min(b.latestDaysAgo, d);
      }
    }
  }

  const themes = [...buckets.values()]
    .map((b) => ({
      theme: b.theme,
      label: b.label,
      keywords: THEME_KEYWORDS[b.theme],
      count: b.count,
      latestDaysAgo: b.latestDaysAgo === Infinity ? null : b.latestDaysAgo,
      examples: b.comments.slice(0, 3),
    }))
    .sort((a, b) => b.count - a.count || a.theme.localeCompare(b.theme));

  return themes;
}
