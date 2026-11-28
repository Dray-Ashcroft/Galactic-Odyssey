/**
 * data/epochs.js
 * ------------------------------------------------------------------
 * SCIENTIFIC DATA MODEL
 *
 * This is the only file that should contain cosmological/astrophysical
 * numbers (times, temperatures, colors used to encode them). Every
 * other module — TemperatureModel, CosmicTimeController, scenes, the
 * UI — reads from here rather than embedding its own constants. That
 * way a scientific correction is a one-line edit in one file, not a
 * hunt through render code.
 *
 * TEMPERATURE HAS TWO DISTINCT CONTEXTS — READ THIS BEFORE EDITING:
 * A single "temperature" field used to span the whole 13-epoch journey,
 * which quietly conflated two different physical quantities: the
 * cosmic microwave background / homogeneous-universe temperature, and
 * the local temperature inside a forming star system. Interpolating
 * between them (e.g. "5 K" cosmic background sliding straight into
 * "1500 K" solar-nebula collapse) implied the whole universe warmed up
 * when the Solar System formed, which is wrong — the Sun's formation
 * is a local event; the cosmic background kept right on cooling,
 * unaffected, in the background (literally). So every epoch now
 * carries up to two separate temperature tracks:
 *
 *   cosmicBackgroundTempStartK / cosmicBackgroundTempEndK
 *     The homogeneous background temperature of the universe as a
 *     whole. Defined and populated for ALL 13 epochs — the CMB didn't
 *     stop existing once stars and planets formed, it just became a
 *     faint, cold, no-longer-interesting ~3-5 K bath in the background.
 *
 *   localTempStartK / localTempEndK
 *     The temperature of a specific local structure — the collapsing
 *     nebula, the protoplanetary disk, the accreting protoplanets.
 *     Only meaningful, and only populated (non-null), from
 *     'solar-nebula' onward: before a star system exists to be "local"
 *     to, this field is `null`.
 *
 *   temperatureContext: 'cosmic-background' | 'local-environment'
 *     Which of the two tracks is the epoch's FEATURED reading — this
 *     is what drives the HUD label switching between "Cosmic
 *     Background Temperature" and "Local Environment Temperature".
 *     Cosmological epochs (0-7) feature the cosmic background, since
 *     no distinct local structure exists yet. Solar-System epochs
 *     (8-12) feature the local reading, since that's the physically
 *     interesting number there — the cosmic background is still
 *     computed for those epochs too, just not the headline value.
 *
 * See core/TemperatureModel.js for how these two tracks are resolved
 * into SimulationState.cosmicBackgroundTemperatureK / localTemperatureK
 * each frame, and core/UIManager.js for how the HUD label switches.
 *
 * Field notes:
 *  - id                    kebab-case identifier, used as the FSM state
 *                           name and the sceneRegistry lookup key.
 *  - tStartSec/tEndSec      cosmic time boundaries, in seconds after t=0,
 *                           on a strictly increasing timeline across the
 *                           whole array (epoch[i].tEndSec === epoch[i+1].tStartSec
 *                           is the design invariant — see console assertion
 *                           at the bottom of this file).
 *  - cosmicBackgroundTemp*  see "TEMPERATURE HAS TWO DISTINCT CONTEXTS" above.
 *  - localTemp*             see above. `null` for epochs before 'solar-nebula'.
 *  - temperatureContext     see above.
 *  - color                  a single hex accent used for this epoch's
 *                           timeline tick, HUD accent, and placeholder
 *                           scene tint. Chosen to roughly track the
 *                           epoch's FEATURED temperature/character
 *                           (white-hot -> ember -> cooling deep blues
 *                           for the cosmic epochs; nebula-orange ->
 *                           dusty tan -> rocky terracotta for the local
 *                           Solar-System epochs) so the color itself
 *                           carries information rather than being
 *                           decorative.
 *  - summary                one or two short, plain sentences for the UI
 *                           description panel — deliberately simplified for
 *                           a Class 12 audience (concise over comprehensive;
 *                           deeper detail belongs in each scene module, not
 *                           here). Each still keeps the ONE misconception
 *                           each epoch most needs to correct: the earliest
 *                           epoch, "not an explosion — space itself
 *                           stretched"; dark ages / cosmic web / galaxy
 *                           formation, gravity building MANY separate
 *                           structures, never one central collapse; galaxy
 *                           formation, a dark-matter clump only becomes a
 *                           galaxy once gas cools and forms stars in it;
 *                           the Milky Way epoch, that star/planet
 *                           formation (including our own Solar System) is
 *                           a separate, much later, local process.
 *
 * These figures are standard-cosmology order-of-magnitude values
 * intended for a *stylized* visualization, not a precision N-body/
 * FRW solver. Anyone tightening the numbers later only needs to edit
 * this file.
 */

export const EPOCHS = [
  {
    id: 'early-universe',
    index: 0,
    name: 'Early Hot, Dense Universe',
    tStartSec: 1e-43,
    tEndSec: 1e-32,
    cosmicBackgroundTempStartK: 1.4e32,
    cosmicBackgroundTempEndK: 1e27,
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#f5f0e6',
    summary:
      'Everything we can observe began extremely hot and dense, at ' +
      'the same temperature everywhere. Space itself expanded ' +
      'everywhere at once (not an explosion from a centre), first in ' +
      'a brief burst called inflation, and cooled as it grew.',
  },
  {
    id: 'expansion-cooling',
    index: 1,
    name: 'Expansion and Cooling',
    tStartSec: 1e-32,
    tEndSec: 1,
    cosmicBackgroundTempStartK: 1e27,
    cosmicBackgroundTempEndK: 1e10,
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#ffb27a',
    summary:
      'Space expanded, causing the Universe to cool. Matter and ' +
      'antimatter annihilated in flashes of light, leaving a tiny ' +
      'excess of matter. As temperatures fell, quarks combined into ' +
      'protons and neutrons.',
  },
  {
    id: 'atom-formation',
    index: 2,
    name: 'Formation of Atoms',
    tStartSec: 1,
    tEndSec: 1.2e13, // ~380,000 years
    // Piecewise clock so each stage gets screen time: free nucleons, fusion
    // (~3 min), long fog, helium atoms (~18-150 kyr), hydrogen atoms (to 380 kyr).
    timeKeys: [[0, 1], [0.06, 10], [0.3, 1200], [0.45, 5.7e11], [0.65, 4.7e12], [1, 1.2e13]],
    backgroundTempKeys: [[0, 1e10], [0.06, 3.5e9], [0.3, 3.6e8], [0.45, 16300], [0.65, 5080], [1, 2940]],
    cosmicBackgroundTempStartK: 1e10,
    cosmicBackgroundTempEndK: 2940,
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#ff8a5c',
    summary:
      'In the first minutes, protons and neutrons fused into the ' +
      'nuclei of helium and a little lithium. About 380,000 years ' +
      'later, nuclei captured electrons to form neutral atoms, and ' +
      'light could travel freely: the Cosmic Microwave Background.',
  },
  {
    id: 'dark-ages',
    index: 3,
    name: 'Dark Ages',
    tStartSec: 1.2e13,
    tEndSec: 4.7e15, // ~150 million years
    cosmicBackgroundTempStartK: 2940,
    cosmicBackgroundTempEndK: 64.5, // CMB at ~150 Myr (z ~ 22.7)
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#3b3550',
    summary:
      'With no stars yet, the Universe stayed dark. But gravity was ' +
      'at work: invisible dark matter kept clumping, and gas fell ' +
      'into these clumps, forming the seeds of the first stars.',
  },
  {
    id: 'first-stars',
    index: 4,
    name: 'First Stars',
    tStartSec: 4.7e15,
    tEndSec: 1.26e16, // ~400 million years
    cosmicBackgroundTempStartK: 64.5,
    cosmicBackgroundTempEndK: 33.5, // ~400 Myr (z ~ 11.3)
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#bfe4ff',
    summary:
      'Gravity gathered dense pockets of primordial gas until the ' +
      'first stars ignited. Massive and short-lived, they soon died ' +
      'in explosions that seeded the Universe with its first heavier ' +
      'elements.',
  },
  {
    id: 'cosmic-web',
    index: 5,
    name: 'Cosmic Web',
    tStartSec: 1.26e16,
    tEndSec: 3.15e16, // ~1 billion years
    cosmicBackgroundTempStartK: 33.5,
    cosmicBackgroundTempEndK: 18.2, // ~1 Gyr (z ~ 5.7)
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#7a8cff',
    summary:
      'Gravity amplified tiny differences in matter density, with ' +
      'dark matter (invisible matter that exerts gravity) forming the ' +
      'underlying structure. Gas accumulated along this vast network ' +
      'of filaments, sheets and dense nodes.',
  },
  {
    id: 'galaxy-formation',
    index: 6,
    name: 'Galaxy Formation',
    tStartSec: 3.15e16,
    tEndSec: 1.26e17, // ~4 billion years
    cosmicBackgroundTempStartK: 18.2,
    cosmicBackgroundTempEndK: 7.14, // ~4 Gyr (z ~ 1.6)
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#ffcf7a',
    summary:
      'Gas gathered within dark-matter halos (regions dominated by ' +
      'dark matter), allowing the first galaxies to form. Continued ' +
      'gas accretion, star formation and galaxy mergers shaped ' +
      'increasingly complex galactic systems.',
  },
  {
    id: 'milky-way',
    index: 7,
    name: 'Milky Way',
    tStartSec: 1.26e17,
    tEndSec: 2.9e17, // ~9.2 billion years
    cosmicBackgroundTempStartK: 7.14,
    cosmicBackgroundTempEndK: 3.88, // ~9.2 Gyr, when the Sun formed (z ~ 0.42)
    localTempStartK: null,
    localTempEndK: null,
    temperatureContext: 'cosmic-background',
    color: '#ffe3b0',
    summary:
      'Our home galaxy, the Milky Way, took shape as a huge spinning ' +
      'spiral of hundreds of billions of stars. Our Solar System ' +
      'would form much later, in one arm of this already-existing ' +
      'galaxy.',
  },
  {
    id: 'solar-nebula',
    index: 8,
    name: 'Solar-Nebula Formation',
    tStartSec: 2.9e17,
    tEndSec: 2.911e17,
    cosmicBackgroundTempStartK: 3.88,
    cosmicBackgroundTempEndK: 3.87, // negligible change: this epoch spans ~35,000 years, far too short for the cosmic background to shift noticeably
    localTempStartK: 15, // a cold molecular-cloud fragment, typical of dense cores that go on to form stars
    localTempEndK: 1500, // the collapsing core heats sharply as it concentrates into a protosun
    temperatureContext: 'local-environment',
    color: '#ff9d5c',
    summary:
      'About 4.6 billion years ago, a region of gas and dust within ' +
      'the Milky Way collapsed under gravity. This formed the ' +
      'rotating Solar Nebula surrounding the young Sun.',
  },
  {
    id: 'protoplanetary-disk',
    index: 9,
    name: 'Protoplanetary Disk',
    tStartSec: 2.911e17,
    tEndSec: 2.912e17,
    cosmicBackgroundTempStartK: 3.87,
    cosmicBackgroundTempEndK: 3.87,
    localTempStartK: 1500,
    localTempEndK: 300,
    temperatureContext: 'local-environment',
    color: '#d9a066',
    summary:
      'The Solar Nebula flattened into a rotating disk of gas and ' +
      'dust around the young Sun. Material closer to the Sun orbits ' +
      'faster than material farther out, following Kepler\u2019s laws ' +
      'of motion.',
  },
  {
    id: 'planetesimal-formation',
    index: 10,
    name: 'Planetesimal Formation',
    tStartSec: 2.912e17,
    tEndSec: 2.9135e17,
    cosmicBackgroundTempStartK: 3.87,
    cosmicBackgroundTempEndK: 3.86,
    localTempStartK: 300,
    localTempEndK: 250,
    temperatureContext: 'local-environment',
    color: '#a9876b',
    summary:
      'Dust and solid particles gradually grew into larger bodies ' +
      'through collisions and gravitational interactions. These ' +
      'planetesimals became the building blocks of planets.',
  },
  {
    id: 'present-day',
    index: 11,
    name: 'Present-Day Solar System',
    tStartSec: 2.9135e17,
    tEndSec: 4.355e17, // ~13.8 billion years
    // Planets finish forming within ~100 Myr of the Sun, so the clock
    // stays near 9.3 Gyr while they form, then runs on to today.
    timeKeys: [[0, 2.9135e17], [0.75, 2.946e17], [1, 4.355e17]],
    backgroundTempKeys: [[0, 3.86], [0.75, 3.83], [1, 2.725]], // CMB follows the same clock
    cosmicBackgroundTempStartK: 3.86,
    cosmicBackgroundTempEndK: 2.725, // CMB temperature today
    localTempStartK: 250,
    localTempEndK: 255, // Earth's approximate blackbody-equilibrium surface temperature
    temperatureContext: 'local-environment',
    color: '#6fd6c9',
    summary:
      'Hot planetesimals collided and merged, growing into the ' +
      'planets, while the young Sun cleared away the leftover gas. ' +
      'The result is the Solar System we see today: the Sun, eight ' +
      'planets and many smaller bodies. Press Form Planets to start.',
  },
];

// Crisp key points shown in the HUD's epoch card (2-3 short lines each),
// in place of the paragraph summary. The full `summary` stays above as
// the reference text. Same facts, checked in the epochs 01-04 science
// review; keep each line short enough for one line on a phone.
const EPOCH_POINTS = {
  'early-universe': [
    'Everything we can see began hot and dense',
    'Same temperature everywhere: no centre',
    'Space expands everywhere (inflation)',
  ],
  'expansion-cooling': [
    'Quarks and gluons form a hot soup',
    'Matter and antimatter annihilate; 1 in a billion survives',
    '~1 µs: quarks join into protons and neutrons',
  ],
  'atom-formation': [
    '~3 min: protons + neutrons fuse into helium nuclei',
    'Free electrons keep light trapped: a glowing fog',
    '~380,000 yr: atoms form, light escapes (CMB)',
  ],
  'dark-ages': [
    'No stars yet: the Universe is dark',
    'Dark matter clumps first under gravity',
    'Gas falls into these clumps',
  ],
  'first-stars': [
    'Gas in dark-matter clumps collapses',
    'The first stars ignite: huge and short-lived',
    'Their explosions spread the first heavier elements',
  ],
  'cosmic-web': [
    'Dark matter forms a web of filaments',
    'Gas flows along the filaments',
    'Galaxies form where filaments meet',
  ],
  'galaxy-formation': [
    'Galaxies grow by merging and pulling in gas',
    'Spiral, elliptical and irregular shapes form',
  ],
  'milky-way': [
    'Our galaxy, the Milky Way, takes shape',
    'Stars gather into spiral arms',
    'The future Solar System lies in one arm',
  ],
  'solar-nebula': [
    '~4.6 billion years ago: a gas cloud collapses',
    'Most of it forms the young Sun',
  ],
  'protoplanetary-disk': [
    'Leftover gas and dust spin into a flat disk',
    'The disk circles the young Sun',
  ],
  'planetesimal-formation': [
    'Dust sticks together into rocky and icy planetesimals',
    'Many melt inside, heated by radioactive elements',
  ],
  'present-day': [
    'Planetesimals collide and merge into planets',
    'The young Sun clears away leftover gas',
    'Today: the Sun, 8 planets and smaller bodies',
  ],
};
for (const e of EPOCHS) e.points = EPOCH_POINTS[e.id];

/** Convenience lookup: epoch id -> epoch object. */
export const EPOCH_BY_ID = Object.fromEntries(EPOCHS.map((e) => [e.id, e]));

/** Total simulated cosmic-time span, used by anything that needs the full range. */
export const COSMIC_TIME_START_SEC = EPOCHS[0].tStartSec;
export const COSMIC_TIME_END_SEC = EPOCHS[EPOCHS.length - 1].tEndSec;

// Design-time sanity check: epochs must be contiguous and strictly ordered.
// This runs once at module load and only logs — it deliberately never
// throws, so a future data edit that's briefly inconsistent doesn't crash
// the whole app while it's being worked on.
(function assertContiguous() {
  for (let i = 1; i < EPOCHS.length; i++) {
    if (EPOCHS[i].tStartSec !== EPOCHS[i - 1].tEndSec) {
      console.warn(
        `[epochs.js] Gap/overlap between "${EPOCHS[i - 1].id}" and "${EPOCHS[i].id}": ` +
          `${EPOCHS[i - 1].id} ends at ${EPOCHS[i - 1].tEndSec}s but ` +
          `${EPOCHS[i].id} starts at ${EPOCHS[i].tStartSec}s.`
      );
    }
  }
})();
