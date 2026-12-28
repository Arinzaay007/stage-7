// Quote integrity: the heart of honest proof.
//
// Rule from the product spec: every quote on a proof card must match its
// source text word-for-word. A quote that does not match is not a small
// problem — it flips the verdict to NO VERDICT. No guesses, no paraphrase.

import { normalizeWs } from './text.js';

// Word-for-word check with whitespace normalization only.
// Case is preserved: a quote differing in capitalization from the source
// is a different quote and fails, which keeps "quote" honest.
export function quoteMatches(quote, source) {
  const q = normalizeWs(quote);
  const s = normalizeWs(source);
  if (!q) return false;
  return s.includes(q);
}

/**
 * Validate a list of quote checks.
 * Each check: { quote, source, label } where `source` is the exact text the
 * quote is supposed to come from.
 * Returns { ok, failures: [{ label, quote, reason }] }.
 */
export function validateQuotes(checks) {
  const failures = [];
  for (const c of checks || []) {
    if (!quoteMatches(c.quote, c.source)) {
      failures.push({
        label: c.label || 'quote',
        quote: c.quote,
        reason: 'quote does not match its source text word-for-word',
      });
    }
  }
  return { ok: failures.length === 0, failures };
}
