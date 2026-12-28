// Production packs, one shape per medium.
//
// The Producer agent fills these from the evidence the swarm gathered:
// demand themes, archive matches, research claims and the Judge's verdict.
// Deterministic templates — the same evidence in means the same pack out.

import { keywordList, formatViews } from './text.js';

function titleCaseWords(words, max) {
  const clean = words.filter(Boolean).slice(0, max);
  return clean.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

// Thumbnail text: hard-capped at 4 words, derived from the idea's own words.
export function thumbnailText(ideaTitle, maxWords = 4) {
  const words = keywordList(ideaTitle).slice(0, maxWords);
  if (words.length === 0) return 'NEW EPISODE';
  return titleCaseWords(words, maxWords);
}

function evidenceLines(judge, themes, research) {
  const lines = [`Stamped ${judge.verdict} by the Judge (${judge.total}/100).`];
  if (themes?.length) {
    lines.push(`Backed by demand themes: ${themes.map((t) => `${t.label} (${t.count})`).join(', ')}.`);
  }
  if (research?.length) {
    lines.push(`Backed by ${research.length} sourced research claim(s).`);
  }
  return lines;
}

export function buildPack(medium, ctx) {
  const { idea, judge, themes, research, analyst, archive } = ctx;
  const topTheme = themes?.[0];
  const themeWord = topTheme ? topTheme.theme : 'niche';
  const nicheWords = titleCaseWords(keywordList(idea.title), 3) || 'This Topic';

  if (medium === 'video') {
    return {
      medium: 'video',
      hook: `In the next 30 seconds: everything ${nicheWords.toLowerCase()} creators keep getting wrong — and the exact setup that fixes it. No fluff, full process.`,
      titles: [
        `I Did ${nicheWords} the Hard Way — Here's What Actually Works`,
        `${nicheWords}: The Exact Setup That Changed Everything`,
        `Stop Guessing ${nicheWords}: Do This Instead`,
      ],
      thumbnailText: thumbnailText(idea.title),
      scriptOutline: {
        beats: [
          `Hook (0:00-0:30): state the pain — the ${themeWord} problem creators hit every week.`,
          `Proof (0:30-1:30): what the research and this channel's archive both say works.`,
          `Setup (1:30-4:00): the exact steps, in order, with the tools named.`,
          `Result (4:00-5:30): what changed after the setup, with the numbers.`,
          `Close (5:30-6:00): the single action to take today, plus the next topic.`,
        ],
      },
      chapters: [
        { at: '0:00', title: 'The problem' },
        { at: '0:30', title: 'What the evidence says' },
        { at: '1:30', title: 'The exact setup' },
        { at: '4:00', title: 'The result' },
        { at: '5:30', title: 'What to do next' },
      ],
      clipMoments: [
        'The one mistake in the first 30 seconds',
        'The exact tool order (screen recording moment)',
        'The before/after number on screen',
      ],
      description: evidenceLines(judge, themes, research).join('\n'),
    };
  }

  if (medium === 'podcast') {
    return {
      medium: 'podcast',
      guestBrief: `A practitioner who runs a faceless ${themeWord} channel and has published the numbers — they can walk the exact setup live.`,
      rundown: [
        { at: '0:00', what: 'Intro and the one question the audience keeps asking' },
        { at: '0:10', what: 'How the guest actually sets up their system, step by step' },
        { at: '0:35', what: 'What failed before they found the working version' },
        { at: '0:50', what: 'Numbers: what changed after the setup' },
        { at: '1:05', what: 'Audience questions from the comments, read verbatim' },
        { at: '1:15', what: 'The mistake most creators make, and the fix' },
      ],
      questions: [
        `What does your ${themeWord} setup look like, end to end?`,
        `Where did the current version start failing?`,
        `What was the first thing you tried that did not work?`,
        `What number moved most after you changed the setup?`,
        `How long does maintenance of the system take now?`,
        `What do your viewers ask you about most here?`,
        `Which part of the process do creators get wrong most often?`,
        `If someone is starting tomorrow, what is the first step?`,
        `What would you stop doing if you started over?`,
        `What is the next thing you want to automate or test?`,
      ],
      showNotes: evidenceLines(judge, themes, research).join('\n'),
      clipMoments: [
        'The exact first step, stated plainly',
        'The before/after numbers',
        'The answer to the most-asked comment',
      ],
      titleOptions: [
        `${nicheWords}, Explained by Someone Who Actually Runs It`,
        `The ${themeWord} Setup That Finally Worked`,
        `We Read Your Comments: The ${nicheWords} Episode`,
      ],
    };
  }

  if (medium === 'music') {
    return {
      medium: 'music',
      trendNotes: `Trend fit: the ${themeWord} theme is the demand the audience is actively asking for right now (${themes?.length || 0} demand theme(s) matched). Catalogue fit: matches the creator's proven "${themeWord}" direction in the archive.`,
      releasePack: {
        title: `${nicheWords} Theme`,
        coverBrief: 'A single bold word — the theme name — on a dark amber studio background. No faces, consistent with the faceless catalogue.',
        rolloutAngles: [
          `Short clip of the hook moment on the channel's existing format`,
          `Behind-the-setup clip: the exact process that inspired the track`,
          `Comment-reply clip answering the top demand theme`,
        ],
        promoHooks: [
          `"The ${themeWord} moment, made into a track."`,
          `"You asked — here it is."`,
        ],
      },
      performanceTargets: {
        expectedViews: analyst?.averageViews ? formatViews(analyst.averageViews) : 'channel average',
        note: 'Target is the channel average; the Judge stamped MAKE against this expectation.',
      },
    };
  }

  // tv
  return {
    medium: 'tv',
    segmentRundown: [
      { at: '0:00', what: 'Segment 1: the ${themeWord} problem, framed with the audience quotes' },
      { at: '0:12', what: 'Segment 2: the exact setup, demonstrated step by step' },
      { at: '0:28', what: 'Segment 3: the numbers — what changed, on screen' },
      { at: '0:40', what: 'Segment 4: viewer questions, answered on camera (no faces — voice and graphics)' },
    ],
    scriptBeats: [
      'Cold open on the most-asked comment, verbatim',
      'Present the research claims that back the approach, on screen',
      'Walk the setup in numbered steps, each on its own card',
      'Show before/after performance numbers',
      'Close on the single next action and the next-episode hook',
    ],
    guestBrief: `A hands-on ${themeWord} practitioner who can demonstrate the setup live, with published results.`,
    nextEpisodeCall: `Ratings-informed next call: build the next episode on ${topTheme ? topTheme.label : 'the matched demand theme'}, the same theme that just carried this one, and retire the format that flopped in the archive.`,
  };
}
