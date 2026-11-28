/**
 * data/chapters.js
 * ------------------------------------------------------------------
 * The four-chapter story the 12 epochs are grouped into, in the order
 * things actually happened: matter forms, dark matter gathers, its
 * gravity lights the first stars, then large-scale structure builds
 * up to our Solar System. Used by StoryOverlay.js for the HUD chapter
 * label and the title card shown when a chapter begins.
 */
export const CHAPTERS = [
  {
    number: 1,
    title: 'From Quarks to Atoms',
    subtitle: 'How the first matter formed',
    epochIds: ['early-universe', 'expansion-cooling', 'atom-formation'],
  },
  {
    number: 2,
    title: 'Dark Matter',
    subtitle: 'The invisible scaffolding',
    epochIds: ['dark-ages'],
  },
  {
    number: 3,
    title: 'The First Stars',
    subtitle: 'Light returns to the Universe',
    epochIds: ['first-stars'],
  },
  {
    number: 4,
    title: 'Building the Universe',
    subtitle: 'From the cosmic web to our Solar System',
    epochIds: [
      'cosmic-web',
      'galaxy-formation',
      'milky-way',
      'solar-nebula',
      'protoplanetary-disk',
      'planetesimal-formation',
      'present-day',
    ],
  },
];

export function chapterForEpoch(epochId) {
  return CHAPTERS.find((c) => c.epochIds.includes(epochId)) ?? null;
}
