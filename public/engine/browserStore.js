// Browser memory store — used by the static preview (e.g. the Vercel demo
// link) where there is no disk. Same interface as the Sprite's file store,
// so the engine code is identical; only where memory lives differs.
// The UI labels this honestly: memory in this preview lives in your browser.

const KEYS = {
  traces: 'backstage.traces',
  runs: 'backstage.runs',
  scorecard: 'backstage.scorecard',
};

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or disabled storage: the run still completes, memory just stops
    // persisting — the UI already labels persistence honestly.
  }
}

export function createBrowserStore({ initialScorecard }) {
  // Seed on first visit so the Grader card has demo data to show. After that,
  // whatever the creator graded lives in localStorage.
  if (!read(KEYS.scorecard, null)) {
    write(KEYS.scorecard, JSON.parse(JSON.stringify(initialScorecard || { predictions: [], lessons: [] })));
  }

  return {
    kind: 'browser',

    appendTrace(trace) {
      const traces = read(KEYS.traces, []);
      traces.push(trace);
      write(KEYS.traces, traces.slice(-500)); // keep the preview light
    },

    getTraces(runId) {
      return read(KEYS.traces, []).filter((t) => t.runId === runId);
    },

    saveRun(run) {
      const runs = read(KEYS.runs, []);
      runs.unshift(run);
      write(KEYS.runs, runs.slice(0, 50));
    },

    getRun(runId) {
      return read(KEYS.runs, []).find((r) => r.runId === runId) || null;
    },

    getScorecard() {
      return read(KEYS.scorecard, { predictions: [], lessons: [] });
    },

    saveScorecard(scorecard) {
      write(KEYS.scorecard, scorecard);
    },
  };
}
