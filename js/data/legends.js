/**
 * data/legends.js
 * ------------------------------------------------------------------
 * Colour keys for the particle-heavy epochs, shown by StoryOverlay.js
 * behind a "Key" button. Colours come from the same sources the
 * scenes use (data/palette.js, QuarkPlasma.js, MatterAntimatter.js,
 * AtomFormationScene.js), so the key always matches what is drawn.
 *
 * Entry: { color: CSS colour, label, note?, style? }
 *   style: 'dot' (default) | 'small' (smaller dot) | 'glow' (soft halo)
 *          | 'ring' (outline circle)
 * Shown in epochs 02-04 only; faded (inactive) in 01; gone from 05 on.
 */
import { PALETTE } from './palette.js';

const css = (c) => `#${c.getHexString()}`;

/** Epochs where the Key button shows but is faded and inactive (a hint that it is coming). */
export const LEGEND_PREVIEW_EPOCHS = ['early-universe'];

export const LEGENDS = {
  'expansion-cooling': [
    { color: '#ef6f78', label: 'Up quark', note: 'larger dot; red, green or blue = colour charge' },
    { color: '#729df0', label: 'Down quark', note: 'smaller dot', style: 'small' },
    { color: '#ffffff', label: 'Gluon', note: 'white spark / thread holding quarks', style: 'small' },
    { color: css(PALETTE.proton), label: 'Proton', note: 'up + up + down', style: 'glow' },
    { color: '#d9dcf0', label: 'Neutron', note: 'up + down + down', style: 'glow' },
    { color: '#ffe2a8', label: 'Matter particle' },
    { color: '#5fe0ff', label: 'Antimatter particle', note: 'meets matter: white flash' },
  ],
  'dark-ages': [
    { color: '#8b80b8', label: 'Gas (hydrogen, helium)', note: 'slowly falls inward', style: 'small' },
    { color: css(PALETTE.darkMatter.clone().multiplyScalar(2.6)), label: 'Dark-matter halo', note: 'invisible clump; its gravity pulls gas in', style: 'glow' },
    { color: '#a99fd6', label: 'Seed of a first star', note: 'densest gas, about to ignite', style: 'glow' },
  ],
  'atom-formation': [
    { color: css(PALETTE.proton), label: 'Proton' },
    { color: css(PALETTE.neutron), label: 'Neutron' },
    { color: css(PALETTE.electron), label: 'Electron' },
    { color: css(PALETTE.electron), label: 'Electron cloud', note: 'where the electron is likely to be', style: 'glow' },
    { color: '#ffcf9a', label: 'Trapped light', note: 'clears when atoms form', style: 'small' },
  ],
};
