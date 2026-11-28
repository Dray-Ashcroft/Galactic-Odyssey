/**
 * core/StoryOverlay.js
 * ------------------------------------------------------------------
 * The story layer on top of the HUD:
 *   - a chapter label above the epoch number ("Chapter 1 · From
 *     Quarks to Atoms"),
 *   - a title card that fades in and out when a new chapter begins,
 *   - a caption pill for each epoch's key moments, kept in step with
 *     the cosmic-time readout (see data/captions.js),
 *   - a colour key ("Key" button) in particle-heavy epochs, so students
 *     can tell protons, neutrons, electrons and quarks apart
 *     (data/legends.js). Open by default; on phones it peeks for a few
 *     seconds then tucks away. Once the student uses the button, their
 *     choice is kept for the session.
 * Listens to the same events UIManager does; never writes state.
 */
import { CHAPTERS, chapterForEpoch } from '../data/chapters.js';
import { resolveCaption } from '../data/captions.js';
import { EPOCHS } from '../data/epochs.js';
import { LEGENDS, LEGEND_PREVIEW_EPOCHS } from '../data/legends.js';

const CARD_HOLD_MS = 2600;
const LEGEND_PEEK_MS = 7000;
const CAPTION_HOLD_MS = 4500;

export class StoryOverlay {
  constructor(eventBus) {
    this._chapterLabelEl = document.getElementById('hud-chapter');
    this._cardEl = document.getElementById('chapter-card');
    this._cardNumberEl = document.getElementById('chapter-card-number');
    this._cardTitleEl = document.getElementById('chapter-card-title');
    this._cardSubtitleEl = document.getElementById('chapter-card-subtitle');
    this._captionEl = document.getElementById('story-caption');
    this._legendEl = document.getElementById('legend');
    this._legendToggle = document.getElementById('legend-toggle');
    this._legendList = document.getElementById('legend-list');
    this._legendOpen = true;
    this._legendTouched = false;
    this._legendTimer = null;
    this._legendToggle.addEventListener('click', () => {
      this._legendTouched = true;
      clearTimeout(this._legendTimer);
      this._legendOpen = !this._legendOpen;
      this._applyLegendOpen();
    });

    this._chapter = null;
    this._epochId = null;
    this._caption = null;
    this._cardTimer = null;

    eventBus.on('epoch:changed', ({ epoch }) => this._onEpoch(epoch));
    eventBus.on('state:changed', ({ state }) => this._onState(state));
    this._cardEl.addEventListener('click', () => this._hideCard());
  }

  _onEpoch(epoch) {
    this._epochId = epoch.id;
    const chapter = chapterForEpoch(epoch.id);
    if (chapter) {
      this._chapterLabelEl.textContent = `Chapter ${chapter.number} of ${CHAPTERS.length} · ${chapter.title}`;
      if (chapter !== this._chapter) this._showCard(chapter);
    }
    this._chapter = chapter;
    this._setCaption(null);
    this._renderLegend(LEGENDS[epoch.id], LEGEND_PREVIEW_EPOCHS.includes(epoch.id));
  }

  _renderLegend(items, preview) {
    clearTimeout(this._legendTimer);
    this._legendEl.classList.toggle('is-preview', Boolean(preview));
    this._legendToggle.disabled = Boolean(preview);
    if (preview) {
      // Faded, inactive button: the key becomes useful from the next epoch.
      this._legendEl.hidden = false;
      this._legendList.hidden = true;
      this._legendToggle.title = 'Colour key: available from the next epoch';
      this._legendToggle.setAttribute('aria-expanded', 'false');
      return;
    }
    this._legendToggle.title = 'Colour key';
    if (!items) {
      this._legendEl.hidden = true;
      return;
    }
    this._legendList.replaceChildren(
      ...items.map((item) => {
        const li = document.createElement('li');
        li.className = 'legend-item';
        const sw = document.createElement('span');
        const styleClass = { small: ' is-small', glow: ' is-glow', ring: ' is-ring' }[item.style] ?? '';
        sw.className = `legend-swatch${styleClass}`;
        sw.style.setProperty('--swatch', item.color);
        const text = document.createElement('span');
        text.textContent = item.label;
        if (item.note) {
          const note = document.createElement('small');
          note.textContent = item.note;
          text.appendChild(note);
        }
        li.append(sw, text);
        return li;
      })
    );
    this._legendEl.hidden = false;
    // On phones the open key covers part of the scene: show it for a few
    // seconds when an epoch with a key starts, then tuck it away behind
    // the button (unless the student has used the button themselves).
    if (!this._legendTouched && window.innerWidth < 640) {
      this._legendOpen = true;
      this._legendTimer = setTimeout(() => {
        this._legendOpen = false;
        this._applyLegendOpen();
      }, LEGEND_PEEK_MS);
    }
    this._applyLegendOpen();
  }

  _applyLegendOpen() {
    this._legendList.hidden = !this._legendOpen;
    this._legendToggle.setAttribute('aria-expanded', String(this._legendOpen));
    this._legendToggle.title = this._legendOpen ? 'Hide colour key' : 'Show colour key';
  }

  _onState(state) {
    const epoch = EPOCHS[state.currentEpochIndex];
    if (!epoch || epoch.id !== this._epochId) return;
    this._setCaption(resolveCaption(epoch.id, state.epochProgress, state.cosmicTimeSec));
  }

  _setCaption(caption) {
    if (caption === this._caption) return;
    this._caption = caption;
    const el = this._captionEl;
    el.classList.remove('is-visible');
    if (!caption) return;
    // Restart the fade-in for the new text.
    void el.offsetWidth;
    el.textContent = caption.text;
    el.classList.add('is-visible');
    // Captions step aside after a few seconds so the scene stays clear.
    clearTimeout(this._captionTimer);
    this._captionTimer = setTimeout(() => el.classList.remove('is-visible'), CAPTION_HOLD_MS);
  }

  _showCard(chapter) {
    this._cardNumberEl.textContent = `Chapter ${chapter.number}`;
    this._cardTitleEl.textContent = chapter.title;
    this._cardSubtitleEl.textContent = chapter.subtitle;
    this._cardEl.classList.add('is-visible');
    clearTimeout(this._cardTimer);
    this._cardTimer = setTimeout(() => this._hideCard(), CARD_HOLD_MS);
  }

  _hideCard() {
    clearTimeout(this._cardTimer);
    this._cardEl.classList.remove('is-visible');
    // The big "Galactic Odyssey" title is shown with the opening chapter
    // card, then tucks away for good, giving the scene the full screen.
    document.getElementById('hud-brand')?.classList.add('is-tucked');
  }
}
