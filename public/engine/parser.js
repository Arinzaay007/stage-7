// Input parsing for Live mode.
//
// Accepts pasted text or .txt / .csv uploads and turns them into a clean
// creator profile: niche, past titles with performance numbers, and comments.
// The UI shows exactly what was parsed (counts + every item) plus any
// validation problems, so a creator never wonders what the swarm saw.

import { normalizeWs } from './text.js';

export const MEDIUMS = ['video', 'podcast', 'music', 'tv'];

/**
 * Parse a free-text paste or a .txt file body.
 *
 * Recognised shapes (line by line):
 *   niche: my niche here            (or "niche = ...")
 *   comment: some viewer comment    (or lines starting with "//")
 *   Title — 12,345 views            (—, –, - or " | " separators)
 *   Title, 12345                    (comma separator; title first)
 *   optional @2026-11-30 or (2026-11-30) date at the end
 *
 * Returns: { niche, videos: [{title, views, date}], comments: [{text, date}],
 *            warnings: [], errors: [], parsedSummary }
 */
export function parseCreatorInput(text, now = new Date()) {
  const errors = [];
  const warnings = [];
  let niche = '';
  const videos = [];
  const comments = [];

  const lines = String(text || '').split(/\r?\n/);

  for (const raw of lines) {
    const line = normalizeWs(raw);
    if (!line) continue;

    // Niche declaration.
    const nicheMatch = line.match(/^niche\s*[=:]\s*(.+)$/i);
    if (nicheMatch) {
      niche = nicheMatch[1].trim();
      continue;
    }

    // Comments.
    const commentMatch = line.match(/^(?:comment\s*[=:]\s*|\/\/)\s*(.+)$/i);
    if (commentMatch) {
      comments.push({ text: commentMatch[1].trim(), date: null });
      continue;
    }

    // Past videos: "Title — 12,345 views" / "Title, 12345" / "Title | 12.3k".
    // An optional trailing date is allowed after the number.
    const videoMatch = line.match(/^(.+?)\s*[—–|,]\s*([\d.,]+)\s*([kKmM])?\s*(?:views|watches)?\s*(?:@?\d{4}-\d{2}-\d{2})?\s*$/);
    if (videoMatch && /[\d]/.test(videoMatch[2])) {
      // Pull an optional trailing date (plain, @-prefixed, or parenthesised)
      // out of the title so it stays a clean title.
      const dateCandidate = (line.match(/(\d{4}-\d{2}-\d{2})/) || [])[1];
      let title = videoMatch[1].trim();
      let date = null;
      if (dateCandidate) {
        date = dateCandidate;
        title = title.replace(new RegExp(`\\s*(?:@|[(])?${dateCandidate}[)\\s]*$`), '').trim();
      }
      if (!title) {
        errors.push(`Could not parse a title from line: "${line}"`);
        continue;
      }
      videos.push({ title, views: parseViews(videoMatch[2], videoMatch[3]), date });
      continue;
    }

    // A line that carries no recognizable structure: keep it as a comment so
    // nothing a creator wrote is silently dropped.
    if (!niche && comments.length === 0 && videos.length === 0) {
      warnings.push(`First line "${line}" does not match the expected format — treated as niche text.`);
      niche = line;
      continue;
    }
    warnings.push(`Line skipped (not a niche, comment, or title+views line): "${line}"`);
  }

  // Validation.
  if (!niche) errors.push('Missing niche. Add a line like "niche: faceless finance automation".');
  if (videos.length === 0) errors.push('No past videos with performance numbers found. Add lines like "My Title — 12,345 views".');
  if (comments.length === 0) warnings.push('No comments provided. The Audience agent will have no demand themes — audience demand will score 0.');

  const parsedSummary = {
    niche: niche || null,
    videoCount: videos.length,
    commentCount: comments.length,
    videos,
    comments,
  };

  return { niche, videos, comments, errors, warnings, parsedSummary };
}

/**
 * Parse a .csv upload. Header row required; flexible column names.
 * Columns: title, views, date, comment (any of these, in any order).
 * Lines with a title + views become videos; lines with only a comment
 * become comments.
 */
export function parseCreatorCsv(text) {
  const errors = [];
  const warnings = [];
  const rows = parseCsvRows(String(text || ''));
  if (rows.length === 0) {
    errors.push('CSV file is empty.');
    return { niche: '', videos: [], comments: [], errors, warnings, parsedSummary: { niche: null, videoCount: 0, commentCount: 0, videos: [], comments: [] } };
  }

  const header = rows[0].map((h) => normalizeWs(h).toLowerCase());
  const col = (name) => header.indexOf(name);
  const cTitle = col('title');
  const cViews = col('views');
  const cDate = col('date');
  const cComment = col('comment');
  const cNiche = col('niche');

  if (cTitle === -1) errors.push('CSV needs a "title" column.');

  let niche = '';
  const videos = [];
  const comments = [];

  for (const row of rows.slice(1)) {
    if (row.length === 1 && !row[0].trim()) continue;
    const title = cTitle !== -1 ? normalizeWs(row[cTitle]) : '';
    const viewsRaw = cViews !== -1 ? normalizeWs(row[cViews]) : '';
    const date = cDate !== -1 && normalizeWs(row[cDate]) ? normalizeWs(row[cDate]) : null;
    const comment = cComment !== -1 ? normalizeWs(row[cComment]) : '';
    const nicheVal = cNiche !== -1 ? normalizeWs(row[cNiche]) : '';
    if (nicheVal && !niche) niche = nicheVal;
    if (title && viewsRaw && /[\d]/.test(viewsRaw)) {
      videos.push({ title, views: parseViews(viewsRaw), date });
    }
    if (comment) {
      comments.push({ text: comment, date });
    } else if (title && !(title && viewsRaw && /[\d]/.test(viewsRaw))) {
      warnings.push(`Row skipped (title without views): "${title}"`);
    }
  }

  if (!niche) errors.push('CSV has no niche value. Add a "niche" column or set niche in the text box.');
  if (videos.length === 0) errors.push('CSV produced no videos with views.');

  return {
    niche,
    videos,
    comments,
    errors,
    warnings,
    parsedSummary: { niche: niche || null, videoCount: videos.length, commentCount: comments.length, videos, comments },
  };
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n') {
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.trim() || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function parseViews(raw, suffix) {
  let n = parseFloat(String(raw).replace(/[,_\s]/g, ''));
  const s = String(suffix || '').toLowerCase();
  if (s === 'k') n *= 1_000;
  else if (s === 'm') n *= 1_000_000;
  else if (String(raw).toLowerCase().includes('k')) n *= 1_000;
  else if (String(raw).toLowerCase().includes('m')) n *= 1_000_000;
  return Math.max(0, Math.round(n));
}
