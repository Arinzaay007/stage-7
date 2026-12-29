// Seed data for the "Judges, start here" demo preset.
//
// This is FICTITIOUS demo data, clearly labelled everywhere it appears. It
// exists so judges can reach the MAKE stamp in one click with no login and no
// keys. Live mode never uses it — Live mode only ever knows what the creator
// actually provides.

export const SEED_LABEL = 'FICTITIOUS SEED DATA — demo preset for Fly.io Hack-mas. Not real analytics.';

export const DEMO_CREATOR = {
  name: 'Arinze (demo creator)',
  channel: 'Ledger Light — faceless finance',
  fictional: true,
  label: SEED_LABEL,
  topics: ['budgeting', 'side income', 'automation tools', 'investing basics', 'creator workflows', 'savings challenges'],
  videos: [
    { title: 'I Automated My Whole Budget in a Weekend', views: 312000, date: '2026-11-28', topic: 'automation tools' },
    { title: '5 Spreadsheet Shortcuts That Save Me an Hour a Day', views: 289000, date: '2026-11-14', topic: 'automation tools' },
    { title: 'How I Track Every Expense Without Thinking About It', views: 241000, date: '2026-10-30', topic: 'budgeting' },
    { title: 'The 30-Day No-Spend Challenge, Actual Results', views: 198000, date: '2026-10-16', topic: 'savings challenges' },
    { title: 'Beginner Investing: My First $1,000, Explained', views: 176000, date: '2026-10-02', topic: 'investing basics' },
    { title: 'Faceless Channels: How I Script Without Showing My Face', views: 265000, date: '2026-09-25', topic: 'creator workflows' },
    { title: 'Everything I Tried to Make Extra Cash This Year', views: 163000, date: '2026-09-12', topic: 'side income' },
    { title: 'The Lazy Budget Method: 20 Minutes a Month', views: 187000, date: '2026-09-30', topic: 'budgeting' },
    { title: 'Best Free Tools for Automating Your Money', views: 96000, date: '2026-12-05', topic: 'automation tools' },
    { title: 'Why I Stopped Using Budget Apps (And What I Use Now)', views: 88000, date: '2026-12-09', topic: 'budgeting' },
    { title: 'Index Funds for People Who Hate Jargon', views: 74000, date: '2026-12-12', topic: 'investing basics' },
    { title: 'Automation Fails That Cost Me a Whole Weekend', views: 81000, date: '2026-11-22', topic: 'automation tools' },
  ],
  comments: [
    { text: 'Automating my whole money setup was the best thing I did this year, more of this please', date: '2026-12-20' },
    { text: 'How exactly did you set up the automation? Step by step please', date: '2026-12-18' },
    { text: 'More automation deep dives, the last setup video was gold', date: '2026-12-22' },
    { text: 'The lazy budget method changed how I track expenses, want the full walkthrough', date: '2026-12-19' },
    { text: 'Please do a budget breakdown like the spreadsheet one but for beginners', date: '2026-12-21' },
    { text: "I still can't track my expenses the way you do", date: '2026-12-17' },
    { text: 'Side income that actually works, not fluff, please', date: '2026-12-16' },
    { text: 'Extra cash ideas you actually tried, we want the real numbers', date: '2026-12-19' },
    { text: 'Index funds explained like that would save me years, do it', date: '2026-12-24' },
    { text: 'Investing content without the jargon, please, last one was too heavy', date: '2026-12-23' },
    { text: 'How do you script these without showing your face? Need that full process', date: '2026-12-15' },
    { text: 'Faceless setup tips for thumbnails and scripts would help a lot', date: '2026-12-20' },
    { text: 'The no-spend challenge part 2 when? Everyone is asking', date: '2026-12-22' },
    { text: 'Another 30-day challenge please, the first one worked', date: '2026-12-25' },
  ],
};

// Seeded demo research. Quotes are verbatim inside each snippet — the Judge
// re-checks that, word for word, before anything gets stamped. Source URLs
// live on a fictional seed domain so no real publication is misrepresented.
export const SEED_RESEARCH = [
  {
    claim: 'Automation tooling is the fastest-growing corner of personal-finance content this year.',
    quote: 'Automation tooling is the fastest-growing corner of personal-finance content this year',
    sourceTitle: 'Seeded demo research digest — creator economy',
    sourceSnippet: 'Automation tooling is the fastest-growing corner of personal-finance content this year, according to a seeded demo research digest.',
    sourceUrl: 'https://stage-7-canuo.sprites.app/seed/research/r1.html',
  },
  {
    claim: 'Viewers reward step-by-step setups more than generic tips.',
    quote: 'viewers reward step-by-step setups more than generic tips',
    sourceTitle: 'Seeded demo research digest — viewer behaviour',
    sourceSnippet: 'In the seeded demo digest: viewers reward step-by-step setups more than generic tips, especially in finance niches.',
    sourceUrl: 'https://stage-7-canuo.sprites.app/seed/research/r2.html',
  },
  {
    claim: 'Faceless channels win on transparent process, not on face time.',
    quote: 'faceless channels win on transparent process, not on face time',
    sourceTitle: 'Seeded demo research digest — faceless channels',
    sourceSnippet: 'Seeded demo research note: faceless channels win on transparent process, not on face time.',
    sourceUrl: 'https://stage-7-canuo.sprites.app/seed/research/r3.html',
  },
  {
    claim: 'Long-form breakdowns of boring systems outperform short listicles here.',
    quote: 'long-form breakdowns of boring systems outperform short listicles here',
    sourceTitle: 'Seeded demo research digest — formats',
    sourceSnippet: 'The seeded demo digest says long-form breakdowns of boring systems outperform short listicles here.',
    sourceUrl: 'https://stage-7-canuo.sprites.app/seed/research/r4.html',
  },
  {
    claim: 'Automated budgeting cuts decision fatigue and lifts retention.',
    quote: 'automated budgeting cuts decision fatigue and lifts retention',
    sourceTitle: 'Seeded demo research digest — retention',
    sourceSnippet: 'Seeded demo finding: automated budgeting cuts decision fatigue and lifts retention for faceless channels.',
    sourceUrl: 'https://stage-7-canuo.sprites.app/seed/research/r5.html',
  },
];

// Three candidate ideas for the demo. The Judge scores all three; the
// swarm presents the winner. The exact repeat and the off-niche idea are
// here on purpose — they show the Judge actually discriminating.
export const SEED_CANDIDATES = [
  {
    title: 'I Automated My Whole Budget in 7 Days — Here\'s the Exact Setup',
    summary: 'A step-by-step walkthrough of automating personal budgeting end to end, with the exact tools and the exact order.',
  },
  {
    title: 'I Automated My Whole Budget in a Weekend',
    summary: "An exact repeat of the channel's proven hit, re-asked by the archive.",
  },
  {
    title: 'Best Mechanical Keyboards of 2027',
    summary: "An off-niche listicle with nothing to do with the channel's proven topics.",
  },
];

// Seeded scorecard so the Grader card has something real to show judges
// straight away: a prediction, what actually happened, and the lesson.
export const SEED_SCORECARD = {
  channelAverageViews: null, // computed at load from the seed videos
  predictions: [
    {
      id: 'seed-p1',
      title: 'The Lazy Budget Method: 20 Minutes a Month',
      verdict: 'MAKE',
      predictedNote: 'expected to beat the channel average',
      createdAt: '2026-09-20T10:00:00.000Z',
      graded: true,
      actualViews: 187000,
      outcome: 'as_predicted',
      hit: true,
      gradedAt: '2026-10-01T09:30:00.000Z',
      lesson: '"The Lazy Budget Method: 20 Minutes a Month" was stamped MAKE and it held: 187K views. Keep leaning into this direction — the evidence that backed the call still applies.',
    },
    {
      id: 'seed-p2',
      title: 'Best Free Tools for Automating Your Money',
      verdict: 'MAKE',
      predictedNote: 'expected to beat the channel average',
      createdAt: '2026-11-25T10:00:00.000Z',
      graded: true,
      actualViews: 96000,
      outcome: 'miss',
      hit: false,
      gradedAt: '2026-12-06T09:30:00.000Z',
      lesson: '"Best Free Tools for Automating Your Money" was stamped MAKE and it missed: 96K views. Log why before the next run — the pattern that backed this call did not transfer.',
    },
    {
      id: 'seed-p3',
      title: 'Index Funds for People Who Hate Jargon',
      verdict: 'KILL',
      predictedNote: 'expected to underperform the channel average',
      createdAt: '2026-12-10T10:00:00.000Z',
      graded: false,
    },
  ],
  lessons: [],
};
