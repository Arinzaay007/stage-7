// Small text helpers shared by every engine module.
// Everything here is deterministic: same input, same output, no randomness.

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those',
  'it', 'its', 'he', 'she', 'they', 'them', 'his', 'her', 'their', 'i', 'me', 'my', 'we', 'us',
  'you', 'your', 'who', 'what', 'when', 'where', 'why', 'how', 'which', 'whom', 'whose',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'do', 'does', 'did', 'doing', 'have', 'has', 'had', 'having',
  'not', 'no', 'so', 'too', 'very', 'just', 'only', 'also', 'about', 'into', 'over', 'under',
  'again', 'once', 'here', 'there', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other',
  'some', 'such', 'up', 'down', 'out', 'off', 'on', 'at', 'in', 'to', 'for', 'of', 'with',
  'as', 'by', 'from', 'would', 'should', 'could', 'can', 'will', 'shall', 'may', 'might', 'must',
  'please', 'like', 'love', 'want', 'need', 'get', 'got', 'go', 'going', 'make', 'made', 'one', 'two',
]);

// Collapse whitespace so quote checks compare words, not accidental double spaces.
export function normalizeWs(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

// Split text into lowercase word tokens. Punctuation becomes separators.
export function tokenize(text) {
  return normalizeWs(text).toLowerCase().split(/[^a-z0-9']+/).filter(Boolean);
}

// The words that actually carry meaning: no stopwords, no bare numbers.
export function keywordSet(text) {
  const words = tokenize(text);
  const out = new Set();
  for (const w of words) {
    if (w.length < 2) continue;
    if (/^\d+$/.test(w)) continue;
    if (STOPWORDS.has(w)) continue;
    out.add(w);
  }
  return out;
}

// Light suffix-stripping so "automated", "automation" and "automate" all
// land on the same root. The same stemmer is applied to both sides of every
// comparison, so matching stays consistent and deterministic.
export function stem(word) {
  const w = word.toLowerCase();
  for (const suffix of ['ion', 'ing', 'ed', 'es', 's', 'e']) {
    if (w.length > suffix.length + 1 && w.endsWith(suffix)) {
      return w.slice(0, -suffix.length);
    }
  }
  return w;
}

// A set of keyword roots — what matching actually uses.
export function stemSet(text) {
  const out = new Set();
  for (const w of keywordSet(text)) out.add(stem(w));
  return out;
}

export function keywordList(text) {
  return [...keywordSet(text)];
}

// Fraction of `a`'s keyword roots that appear in `b`'s stem set (0..1).
export function overlapRatio(aText, bText) {
  const a = stemSet(aText);
  if (a.size === 0) return 0;
  const b = stemSet(bText);
  let hits = 0;
  for (const w of a) if (b.has(w)) hits += 1;
  return hits / a.size;
}

export function jaccard(aText, bText) {
  const a = keywordSet(aText);
  const b = keywordSet(bText);
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  return inter / (a.size + b.size - inter);
}

// Whole-word, case-insensitive check that `word` appears in `text`.
export function containsWord(text, word) {
  const t = normalizeWs(text).toLowerCase();
  const w = normalizeWs(word).toLowerCase();
  if (!w) return false;
  return new RegExp(`\\b${escapeRegExp(w)}\\b`).test(t);
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

export function formatViews(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v % 1_000_000 === 0 ? 0 : 1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(v % 1_000 === 0 ? 0 : 1)}K`;
  return String(v);
}

// Whole days between two ISO dates (b - a). Negative if b is before a.
export function daysBetween(aIso, bIso) {
  const a = new Date(aIso).getTime();
  const b = new Date(bIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function daysAgo(iso, now = new Date()) {
  return daysBetween(iso, now.toISOString());
}
