# BACKSTAGE — the producer who knows your channel better than you do.

A personal agent swarm for content creators — YouTube and video creators, podcasters,
music artists, and TV channels — built for **[Fly.io Hack-mas 2026](https://fly.io/hackmas/)**.
BACKSTAGE lives on a Fly.io Sprite and runs the whole loop you keep doing alone:
research → decision → production pack → publish → grade → memory. You ask "what's my
next video?" and a crew of agents gathers live evidence, searches your archive, reads
your comments, checks your past performance, and a deterministic Judge stamps the call —
MAKE, KILL, or NO VERDICT — with a proof card every claim on it can be checked against.

**Live demo:** [https://backstage-hackmas.vercel.app](https://backstage-hackmas.vercel.app) — click **"Judges, start here"**, no login, no keys. The static preview runs the identical engine with memory in your browser; the Sprite server version keeps memory on disk and streams traces over SSE.

---

## Who this is for

Content creators of every kind: video channels (faceless ones included), podcasters,
music artists, and TV shows. Their shared pain is the same: research takes hours, ideas
are guesses, production is scattered across tools, and the performance lessons get
forgotten after every upload. BACKSTAGE closes that loop. One producer, every medium.

## Why I built it (the builder's why)

I run faceless YouTube channels myself — researching topics, writing scripts, picking
titles and thumbnails, and guessing what will perform, alone, every few days. BACKSTAGE
is the producer I never had: a swarm that remembers everything my channels made, what
viewers asked for, and what actually performed, then stamps the next move with proof.
The judges' prize is a personal agent, not enterprise SaaS — this is mine.

## The loop

You ask: **"What's my next video / episode / release / show?"** The swarm runs:

1. **Researcher** — live niche research (Tavily). Every claim is quoted verbatim with a
   source link. Never invents a source; no source = the claim is dropped.
2. **Archivist** — searches your archive memory (Pinecone hybrid search; Box for source
   files) and returns matches with dates and performance.
3. **Audience** — clusters your comments into demand themes with counts and verbatim
   example quotes.
4. **Analyst** — reads your past performance: which topics, titles, formats and lengths
   won or flopped.
5. **Judge** — **deterministic scoring code. AI never stamps; code stamps.** Every idea
   gets MAKE / KILL / NO VERDICT with all four score components shown.
6. **Producer** — builds the production pack for the chosen medium.
7. **Grader** — after you publish and enter the real numbers, it scores the prediction,
   marks hit/miss, and writes the lesson to memory. The producer gets smarter every upload.

Each agent has one job and writes a trace — inputs, connector called, route, result
summary, timestamp — to shared memory, and the control room shows traces live as they
fire.

## Why this needs a Sprite

| Sprite feature | What it does for BACKSTAGE |
| --- | --- |
| **Persistence** | Channel memory that compounds. The scorecard, lessons, traces and exports live on disk (a Fly volume at `/data`), so the producer survives restarts and gets smarter with every upload. |
| **Connectors** | Keys stay off the machine. The Sprite discovers gateway URLs at runtime and **never sends an Authorization header** — the gateway attaches the key. Demo runs need no keys at all. |
| **Isolation** | Unreleased work stays sealed: scripts, masters and private archives never leave the hardware-isolated Sprite except through the connector gateways you allow. |

## Connectors — what each one does, and where judges see it

| Connector | Job in the swarm | Where you see it |
| --- | --- | --- |
| **Tavily** | Researcher: live niche research, every claim quoted with a source link | Research quotes + links on the proof card; the Researcher trace |
| **Pinecone** | Archivist + swarm shared memory: hybrid archive search (exact words + meaning), traces, embeddings | Archive matches on the proof card; the Archivist trace |
| **Box** | Creator files: read scripts/masters/archives, write production packs and proof cards back | "Save the pack" panel — Box write-back when live, labelled local export when not |
| **Deepgram** | Voice in the loop: the producer reads verdicts aloud; creator audio is transcribed | Voice controls on the grader card |

Connectors are modular — each one is a small gateway client behind the same interface, so
a new Hack-mas partner drops in without touching the swarm. When a connector is offline,
BACKSTAGE falls back honestly and **labels it**: `fallback` (labelled local path),
`seed` (the demo's fictional data — never presented as live), `local` (deterministic
computation), or `live` (the gateway answered). It never fakes a call, a score, a quote,
or a performance number.

## Judge scoring — deterministic, documented, tested

Each idea is scored 0–100 from four components:

| Component | Range | How it's scored |
| --- | --- | --- |
| Audience demand | 0–35 | 6 points per matching comment theme + recency bonus (13 if the newest matching comment is ≤ 14 days old, 7 if ≤ 60 days), capped at 35 |
| Archive fit | 0–25 | 7 points per proven topic cluster the idea touches, minus 15 if it repeats a past title exactly, floored at 0 |
| Performance match | 0–25 | 25 × (winner-overlap − flop-overlap + 0.5), clamped 0–25 |
| Research strength | 0–15 | 3 points per valid sourced claim (verbatim quote **and** a source link). No source = claim dropped |

**Verdicts:** MAKE ≥ 65, KILL ≤ 40, anything between = NO VERDICT with the missing
evidence named. Every component is shown on the proof card.

**Quote rule:** every quote must match its source text word-for-word. Break a quote and
the Judge flips the stamp to NO VERDICT — it never guesses. Doubt is always NO VERDICT.

## What's in the box (MVP)

1. **"Judges, start here" preset** — no login, one click. Uses a seeded, clearly-labelled
   fictional demo creator (past videos with titles/views, comments, performance).
   "What's my next video?" → swarm traces fire live → MAKE stamp with proof → full
   production pack → grader card showing a past prediction vs reality.
2. **Live mode** — pick a medium (video / podcast / music / TV), paste your niche, past
   titles with performance numbers and comments, or upload `.txt` / `.csv`. Same loop on
   real input. Input is validated and the UI shows exactly what was parsed.
3. **Proof card** — idea, demand evidence (quotes + counts), archive matches, research
   quotes + links, four score components, verdict stamp, timestamp, content hash.
4. **Swarm control room** — live agent traces: connector, route, result, honest status.
5. **Scorecard** — predictions, graded outcomes, hit rate. Persists on the Sprite across
   restarts.
6. **Box write-back** — the pack and proof card are saved to Box when the connector is
   live; labelled local export when it is not.

## Run it

```bash
# Fresh clone: install, test, start — no keys, no login
npm install
npm test          # judge thresholds, quote matching, grader, parsing, fallbacks, persistence
npm start         # http://localhost:8080
```

Open the page, click **"Judges, start here"**, and watch the crew fire.

### Run it on a Fly.io Sprite

```bash
fly launch --generate-name
fly volume create backstage-data   # the /data mount holds channel memory
fly deploy
fly secrets set BACKSTAGE_GATEWAYS='{"tavily":"https://…","pinecone":"https://…","box":"https://…","deepgram":"https://…"}'
```

Gateway configuration (env names, JSON form) is documented in `.env.example`. The Sprite
probes each gateway's `/health` at startup; unreachable or unconfigured gateways run on
honest labelled fallbacks.

## The story in the demo (2 minutes)

Arinze: "I run faceless channels alone. Research, scripts, thumbnails, guessing what
performs — that's my week. So I built the producer I never had." → "What's my next
video?" → swarm traces fire → MAKE stamp with comment proof + archive match → production
pack → grader: last prediction vs reality → end on the stamp. *The producer who knows
your channel better than you do.*

## Honest limits

- The demo preset's archive, comments and research are **fictional seed data**, labelled
  everywhere they appear.
- Live mode only knows what you provide: your niche, your past titles with your numbers,
  and your comments.
- Performance analysis works on the numbers you give it. It does not call YouTube,
  Spotify or Nielsen APIs unless a connector proves otherwise.
- Predictions are scored, not guaranteed — the Grader exists precisely because calls
  can miss.
- Without a Tavily gateway, research claims carry no source and are dropped from scoring
  (research strength = 0). BACKSTAGE will tell you that instead of inventing a source.
- Quotes must match their sources word-for-word; a broken quote forces NO VERDICT.

## Engineering

- **Node, zero runtime dependencies.** The engine is isomorphic ESM: the same modules
  power the Sprite server (disk memory, SSE trace streaming) and the static preview
  (browser memory), so there is one implementation and nothing to trust twice.
- **Tests** (`node:test`, no framework needed): judge thresholds and component maths,
  quote matching and the broken-quote rule, grader hit/miss and lessons, input parsing
  (paste/.txt/.csv), fallback labelling, and scorecard persistence across restarts.
- **CI** runs the suite on every push and PR (`.github/workflows/ci.yml`).
- **No secrets in repo, commits, or PR text.** Keys live at the connector gateways.

## Repository layout

```
server.js              Sprite server: static UI, API, SSE trace streaming, persistence
src/fileStore.js       disk-backed memory (traces, runs, scorecard, exports)
public/engine/         the isomorphic engine (swarm, judge, grader, parser, connectors)
public/                studio UI (index.html, styles.css, app.js)
test/                  node:test suites
fly.toml / Dockerfile  Sprite deployment
```

Built during Fly.io Hack-mas 2026, on a Sprite, with connectors doing real jobs. Original
code and design.
