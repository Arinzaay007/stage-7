# STAGE 7 — Your podcast. Every language. Your voice.

A personal agent crew for content creators — YouTube and video creators, podcasters,
music artists, and TV channels — built for **[Fly.io Hack-mas 2026](https://fly.io/hackmas/)**.
STAGE 7 lives on a Fly.io Sprite, and its headline act is **THE TRANSLATOR**: you upload one
finished recording, the crew transcribes it, translates it, and speaks it back in the
listener's language. **One recording, every audience on Earth.**

Underneath the Translator, the same seven-agent producer crew runs the loop you keep doing
alone: research → decision → production pack → publish → grade → memory. You ask "what's my
next video?" and the crew gathers live evidence, searches your archive, reads your comments,
checks your past performance, and a deterministic Judge stamps the call — MAKE, KILL, or
NO VERDICT — with a proof card every claim on it can be checked against.

**Live demo:** [https://stage-7-canuo.sprites.app](https://stage-7-canuo.sprites.app) — runs on a
Fly.io Sprite. Click **"THE TRANSLATOR — try it now"**, no login, no keys.

---

## Who this is for

Content creators of every kind: video channels (faceless ones included), podcasters,
music artists, and TV shows. Their shared pain is the same: research takes hours, ideas are
guesses, production is scattered across tools, and the performance lessons get forgotten
after every upload. And the biggest one: **your audience speaks every language, but your
recording only speaks yours.** STAGE 7 closes both loops.

## Why I built it (the builder's why)

I run faceless YouTube channels myself — researching topics, writing scripts, picking titles
and thumbnails, and guessing what will perform, alone, every few days. STAGE 7 is the
producer I never had: a crew that remembers everything my channels made, what viewers asked
for, and what actually performed, then stamps the next move with proof. And because I'd
rather reach every listener than just the ones who speak my language, THE TRANSLATOR is the
headline: one finished recording, in the language of whoever is listening. The judges' prize
is a personal agent, not enterprise SaaS — this is mine.

## THE TRANSLATOR — the headline act

Upload an MP3, WAV, or M4A in **THE TRANSLATOR** panel (or record right in your browser with
the microphone button). The Sprite sends the audio to Deepgram for transcription through the
gateway — **the same pattern as every other connector: the Sprite never holds a key, the
gateway attaches it.** The transcript comes back with timestamps and is shown verbatim.

Then you pick one or more listener languages — **Spanish, French, Portuguese, German,
Yoruba, Hausa, Arabic, Hindi** — and the crew translates the transcript via MyMemory's public
keyless API and speaks each translation back with the browser voice engine, with the correct
`lang` set so the right accent is used. **Nothing is ever faked:** without a live Deepgram
gateway there is no transcript, and without a reachable translation service there are no
translations — the panel says exactly that.

**Live interpreting mode** records as you speak and transcribes each audio chunk through the
gateway, translating and speaking each finished sentence seconds behind you. It is chunked,
not magic real-time — and the panel labels exactly how far behind it runs.

**Box library:** one click saves the original transcript and every language version as files
to your Box account through the real multipart upload, and shows the **Box file IDs as
proof**.

**Episode memory:** one click embeds the transcript into your Pinecone `creator-archive`,
and the **"ask the archive"** box finds the episode moment by meaning — including queries
typed in another language — through vector search, with a labelled local keyword fallback
when the Pinecone gateway is offline.

## The crew

THE TRANSLATOR leads; the seven-agent producer crew runs underneath, untouched:

| Stage name | Job |
| --- | --- |
| **THE TRANSLATOR** | The headline act: transcribe a finished recording, translate it, and speak it back in the listener's language |
| **THE SCOUT** | Live niche research (Tavily), every claim quoted with a source link |
| **THE MEMORY** | Archive search (Pinecone hybrid), episode memory, traces |
| **THE CROWD** | Demand themes from comments, with counts and verbatim quotes |
| **THE SCOREKEEPER** | Performance patterns from the numbers you provide |
| **THE JUDGE** | Deterministic scoring code — AI never stamps; code stamps MAKE / KILL / NO VERDICT |
| **THE PACK MAKER** | Builds the production pack for the chosen medium |
| **THE VOICE** | Grades the prediction against reality and writes the lesson to memory |

Each agent has one job and writes a trace — inputs, connector called, route, result
summary, timestamp — to shared memory, and the control room shows traces live as they fire.

## Why this needs a Sprite

| Sprite feature | What it does for STAGE 7 |
| --- | --- |
| **Persistence** | Channel memory that compounds. The scorecard, lessons, traces, saved episodes and exports live on disk (a Fly volume at `/data`), so the crew survives restarts and the Translator's episode memory keeps every recording you've archived. |
| **Connectors** | Keys stay off the machine. The Sprite discovers gateway URLs at runtime and **never sends an Authorization header** — the gateway attaches the key. Demo runs need no keys at all. |
| **Isolation** | Unreleased work stays sealed: scripts, masters, recordings and private archives never leave the hardware-isolated Sprite except through the connector gateways you allow. |

## Connectors — what each one does, and where judges see it

| Connector | Job in the crew | Where you see it |
| --- | --- | --- |
| **Deepgram** | THE TRANSLATOR: transcribe the finished recording (and live interpreting chunks); Aura speech where the model fits | THE TRANSLATOR panel transcript + live stream; voice controls |
| **MyMemory** | THE TRANSLATOR: translate the transcript into the listener's language — 8 languages, public keyless API | Translation cards in THE TRANSLATOR panel |
| **Tavily** | THE SCOUT: live niche research, every claim quoted with a source link | Research quotes + links on the proof card; the Scout trace |
| **Pinecone** | THE MEMORY: archive search, episode memory, embeddings — meaning-based, any language | Archive matches; episode memory; ask-the-archive search |
| **Box** | Creator files: read scripts/masters/archives, write the transcript and each language version back | Box library save — file IDs shown as proof |

Connectors are modular — each one is a small gateway client behind the same interface, so a
new Hack-mas partner drops in without touching the crew. When a connector is offline, STAGE 7
falls back honestly and **labels it**: `live` (the gateway answered), `fallback` (labelled
local path), `seed` (the demo's fictional data — never presented as live), or `local`
(deterministic computation). It never fakes a call, a score, a quote, a transcript, or a
performance number.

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

1. **THE TRANSLATOR** — upload MP3/WAV/M4A or record in the browser → Deepgram transcript
   with timestamps → pick languages (es/fr/pt/de/yo/ha/ar/hi) → MyMemory translations →
   speak each one in the right language. Every step labelled live or fallback.
2. **Live interpreting** — record while you speak; each finished sentence is transcribed,
   translated, and spoken in the listener's language seconds behind you, with the latency
   labelled honestly.
3. **Box library save** — the transcript and every language version are saved to Box
   (multipart upload, real file IDs shown); labelled local export when offline.
4. **Episode memory + ask the archive** — the transcript is embedded into Pinecone; a query
   in any language finds the moment by meaning; offline fallback is labelled local search.
5. **"Judges, start here" preset** — no login, one click. Uses a seeded, clearly-labelled
   fictional demo creator. "What's my next video?" → crew traces fire live → MAKE stamp
   with proof → full production pack → grader card.
6. **Live mode** — pick a medium (video / podcast / music / TV), paste your niche, past
   titles with performance numbers and comments, or upload `.txt` / `.csv`. Same loop on
   real input.
7. **Proof card** — idea, demand evidence (quotes + counts), archive matches, research
   quotes + links, four score components, verdict stamp, timestamp, content hash.
8. **Swarm control room** — live agent traces: connector, route, result, honest status.
9. **Scorecard** — predictions, graded outcomes, hit rate. Persists on the Sprite across
   restarts.

## Run it

```bash
# Fresh clone: install, test, start — no keys, no login
npm install
npm test          # judge thresholds, quote matching, grader, parsing, translator parsing, fallbacks, persistence
npm start         # http://localhost:8080
```

Open the page, click **"THE TRANSLATOR — try it now"**, upload a short audio clip, and watch
the transcript, translations, and speech land. (Without gateway env vars the translator
labels everything `fallback` — the honest path.)

### Run it on a Fly.io Sprite

```bash
fly launch --generate-name
fly volume create stage7-data   # the /data mount holds channel memory + saved episodes
fly deploy
fly secrets set STAGE7_GATEWAYS='{"tavily":"https://…","pinecone":"https://…","box":"https://…","deepgram":"https://…"}'
```

Gateway configuration (env names, JSON form) is documented in `.env.example`. The Sprite
probes each gateway's `/health` at startup; unreachable or unconfigured gateways run on
honest labelled fallbacks.

## Testing the Translator in 60 seconds

1. **Run locally** (`npm start`), or open the live demo at
   [https://stage-7-canuo.sprites.app](https://stage-7-canuo.sprites.app).
2. Scroll to **THE TRANSLATOR**, pick a short audio file (MP3/WAV/M4A), and load it — or
   click **Record in browser** and say a few sentences.
3. Check Spanish (and any other language chips), press **Transcribe → translate → speak**.
   With a live gateway the transcript, translations, and speech arrive labelled `live`;
   without one, every step says exactly why it fell back.
4. Press **Save to Box library** and **Save to episode memory**, then type a question in
   the **ask the archive** box (try it in another language) and press **Search**.

## The story in the demo (2 minutes)

Arinze: "I run faceless channels alone. Research, scripts, thumbnails, guessing what
performs — that's my week. And my audience speaks every language, but my recordings only
speak mine. So I built the crew I never had — and its headline act, THE TRANSLATOR." →
upload a finished episode → live transcript → translate into Spanish, French, Yoruba →
speak each back → save the transcript and every language version to the Box library → embed
the episode and ask the archive a question in another language → then switch to "What's my
next video?" → crew traces fire → MAKE stamp with comment proof + archive match → production
pack → grader: last prediction vs reality → end on the stamp. *Your podcast. Every language.
Your voice.*

## Honest limits

- The demo preset's archive, comments and research are **fictional seed data**, labelled
  everywhere they appear.
- A transcript is never invented: without a live Deepgram gateway, THE TRANSLATOR says so
  and shows nothing. The same goes for translations — without a reachable translation
  service, no text appears as if it were translated.
- Live interpreting is chunked: each sentence lands seconds behind the speaker, and the
  panel labels exactly how far behind it runs. It is not magic real-time — it is honest,
  labelled latency.
- Translation quality depends on the free MyMemory service; long passages are chunked at
  word boundaries, and the panel labels the source of every translation.
- The crew only knows what you provide: your niche, your past titles with your numbers, and
  your comments. It does not call YouTube, Spotify or Nielsen APIs unless a connector
  proves otherwise.
- Predictions are scored, not guaranteed — the Grader exists precisely because calls can
  miss.
- Quotes must match their sources word-for-word; a broken quote forces NO VERDICT.

## Engineering

- **Node, zero runtime dependencies.** The engine is isomorphic ESM: the same modules power
  the Sprite server (disk memory, SSE trace streaming) and the static preview (browser
  memory), so there is one implementation and nothing to trust twice.
- **Tests** (`node:test`, no framework needed): judge thresholds and component maths, quote
  matching and the broken-quote rule, grader hit/miss and lessons, input parsing
  (paste/.txt/.csv), **translator parsing** (Deepgram transcript shapes, MyMemory response
  shapes, chunking, sentence splitting, offline fallbacks), and scorecard persistence across
  restarts.
- **CI** runs the suite on every push and PR (`.github/workflows/ci.yml`).
- **No secrets in repo, commits, or PR text.** Keys live at the connector gateways; the
  Sprite never sends an Authorization header.

## Repository layout

```
server.js              Sprite server: static UI, API, SSE trace streaming, persistence
src/fileStore.js       disk-backed memory (traces, runs, scorecard, episodes, exports)
public/engine/         the isomorphic engine (swarm, judge, grader, parser, translator, connectors)
public/                studio UI (index.html, styles.css, app.js)
test/                  node:test suites
fly.toml / Dockerfile  Sprite deployment
```

Built during Fly.io Hack-mas 2026, on a Sprite, with connectors doing real jobs. Original
code and design.
