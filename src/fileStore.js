// File-backed memory store for the Sprite.
//
// This is the persistence layer that makes the Sprite load-bearing: the
// scorecard, predictions, lessons and run traces live on the machine's disk
// (mounted at /data by fly.toml), so the producer's memory survives restarts
// and compounds across every upload. Nothing here needs a database.

import fs from 'node:fs';
import path from 'node:path';

export function createFileStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const tracesFile = path.join(dir, 'traces.jsonl');
  const runsDir = path.join(dir, 'runs');
  fs.mkdirSync(runsDir, { recursive: true });
  const scorecardFile = path.join(dir, 'scorecard.json');
  const exportsDir = path.join(dir, 'exports');
  const episodesFile = path.join(dir, 'episodes.jsonl');

  const readJson = (file, fallback) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return fallback;
    }
  };

  return {
    kind: 'sprite-disk',
    dir,

    appendTrace(trace) {
      fs.appendFileSync(tracesFile, `${JSON.stringify(trace)}\n`);
    },

    getTraces(runId) {
      try {
        return fs.readFileSync(tracesFile, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l))
          .filter((t) => !runId || t.runId === runId);
      } catch {
        return [];
      }
    },

    saveRun(run) {
      fs.writeFileSync(path.join(runsDir, `${run.runId}.json`), JSON.stringify(run, null, 2));
    },

    getRun(runId) {
      try {
        return JSON.parse(fs.readFileSync(path.join(runsDir, `${runId}.json`), 'utf8'));
      } catch {
        return null;
      }
    },

    getScorecard() {
      return readJson(scorecardFile, null);
    },

    saveScorecard(scorecard) {
      fs.writeFileSync(scorecardFile, JSON.stringify(scorecard, null, 2));
    },

    saveExport(filename, content) {
      fs.mkdirSync(exportsDir, { recursive: true });
      const file = path.join(exportsDir, filename);
      fs.writeFileSync(file, content);
      return file;
    },

    // Episode memory: transcripts saved to the archive, used by the archive
    // search fallback when the Pinecone gateway is offline.
    saveEpisode(episode) {
      fs.appendFileSync(episodesFile, `${JSON.stringify(episode)}\n`);
    },

    getEpisodes() {
      try {
        return fs.readFileSync(episodesFile, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
  };
}
