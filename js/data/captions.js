/**
 * data/captions.js
 * ------------------------------------------------------------------
 * Short on-screen captions for the key moment in each epoch, shown by
 * StoryOverlay.js. Each caption triggers either at a real cosmic time
 * (`atTimeSec`, matched against the HUD's own cosmic-time readout, so
 * caption and clock always agree) or, where the scene shows the event
 * at a set point in the epoch, at `atProgress` (0..1). The latest
 * triggered caption stays up until the next one; seeking backward
 * shows the right one again.
 *
 * Kept short (one line on a phone where possible). Class 11/12 level.
 */
const MIN = 60;
const YEAR = 3.156e7;

export const CAPTIONS = {
  'early-universe': [
    { atProgress: 0, text: 'Everything we can see today was packed tiny, hot and dense' },
    { atProgress: 0.3, text: 'Inflation: space stretches enormously in under 10⁻³² s' },
    { atProgress: 0.65, text: 'No centre: it was equally hot everywhere, and expands everywhere' },
  ],
  'expansion-cooling': [
    { atProgress: 0, text: 'Quarks and gluons: a hot, churning soup' },
    { atTimeSec: 1e-20, text: 'Matter and antimatter form in pairs and annihilate into light' },
    { atTimeSec: 1e-6, text: '~1 microsecond: quarks lock into threes. Proton = up + up + down' },
    { atTimeSec: 1e-5, text: 'Neutron = up + down + down. Gluons hold each trio together' },
    { atTimeSec: 1e-4, text: 'Nearly all matter and antimatter annihilate; ~1 in a billion matter particles survive' },
    { atTimeSec: 1e-2, text: 'Those survivors, protons and neutrons, fill the cooling Universe' },
  ],
  'atom-formation': [
    { atProgress: 0, text: 'Protons, neutrons and electrons fly freely in a hot plasma' },
    { atProgress: 0.06, text: 'A lone proton is already a hydrogen nucleus: the first and simplest' },
    { atTimeSec: 1.5 * MIN, text: '~3 minutes: protons and neutrons fuse into helium nuclei' },
    { atTimeSec: 20 * MIN, text: 'Result by mass: ~75% hydrogen, ~25% helium, a trace of lithium' },
    { atTimeSec: 100 * YEAR, text: 'Free electrons scatter light: the Universe is still a glowing fog' },
    { atProgress: 0.47, text: 'Helium nuclei hold electrons more tightly, so they capture them first' },
    { atProgress: 0.55, text: 'Each captured electron gives off a flash of light' },
    { atProgress: 0.68, text: 'As it cools further, hydrogen captures its electron' },
    { atProgress: 0.88, text: '~380,000 years: atoms are neutral, light travels freely (the CMB)' },
  ],
  'dark-ages': [
    { atProgress: 0, text: 'Dark Ages: no stars yet, only cooling gas and darkness' },
    { atProgress: 0.3, text: 'Dark matter, invisible but with gravity, clumps together first' },
    { atProgress: 0.65, text: 'Gas falls into these dark-matter clumps (halos)' },
  ],
  'first-stars': [
    { atProgress: 0, text: 'Inside dark-matter halos, gas cools and collapses' },
    { atProgress: 0.3, text: 'Gravity pulls the gas into clumps: the first stars ignite' },
    { atProgress: 0.55, text: 'A huge first star dies in a supernova' },
    { atProgress: 0.72, text: 'Its debris, now with heavier elements, forms several smaller stars' },
    { atProgress: 0.86, text: 'Tap a star to explode it, then tap its cloud to form new stars' },
  ],
  'cosmic-web': [
    { atProgress: 0, text: 'Dark matter has been gathering since the Big Bang: the cosmic web' },
    { atProgress: 0.35, text: "Gas follows dark matter's gravity along the filaments" },
    { atProgress: 0.65, text: 'Galaxies light up where the filaments meet' },
  ],
  'galaxy-formation': [
    { atProgress: 0, text: 'Galaxies grow by merging and pulling in gas' },
    { atProgress: 0.5, text: 'Spiral, elliptical and irregular galaxies take shape' },
  ],
  'milky-way': [
    { atProgress: 0, text: 'Our galaxy, the Milky Way, takes shape' },
    { atProgress: 0.6, text: 'In one spiral arm: the future Solar System' },
  ],
  'solar-nebula': [
    { atProgress: 0, text: '~4.6 billion years ago: a cloud of gas and dust floats in a spiral arm' },
    { atProgress: 0.35, text: 'Gravity pulls it in; it spins faster as it shrinks' },
    { atProgress: 0.7, text: 'Most of it falls inward and the young Sun ignites' },
  ],
  'protoplanetary-disk': [
    { atProgress: 0, text: 'The rest spins into a flat disk of gas and dust' },
    { atProgress: 0.4, text: 'Inner dust orbits faster than outer dust' },
    { atProgress: 0.7, text: 'Dark gaps open where young planets clear their paths' },
  ],
  'planetesimal-formation': [
    { atProgress: 0, text: 'In the disk, dust grains swirl together into clumps' },
    { atProgress: 0.3, text: 'Clumps stick and grow into rocky planetesimals' },
    { atProgress: 0.6, text: 'Many melt inside, heated by radioactive elements; inner ones run hottest' },
  ],
  'present-day': [
    { atProgress: 0, text: 'Press Form Planets: planetesimals speed up and smash together' },
    { atProgress: 0.22, text: 'Collisions shatter them; gravity gathers the debris into planets' },
    { atProgress: 0.45, text: 'The molten young planets cool; the thick disk of gas and dust clears' },
    { atProgress: 0.62, text: 'Each planet sweeps its own clear orbit around the Sun' },
    { atProgress: 0.78, text: 'Within ~100 million years the planets are formed' },
    { atProgress: 0.9, text: 'Today: the Sun, eight planets and smaller bodies' },
  ],
};

/** Latest caption triggered at this moment, or null. Pure. */
export function resolveCaption(epochId, progress, cosmicTimeSec) {
  const list = CAPTIONS[epochId] ?? [];
  let current = null;
  for (const c of list) {
    const hit = c.atTimeSec != null ? cosmicTimeSec >= c.atTimeSec : progress >= c.atProgress;
    if (hit) current = c;
  }
  return current;
}
