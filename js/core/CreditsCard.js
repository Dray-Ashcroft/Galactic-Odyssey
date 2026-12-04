/**
 * core/CreditsCard.js
 * ------------------------------------------------------------------
 * The © button beside the epoch title and the credits card it opens:
 * concept and science, every 3D model's creator (CC BY 4.0) and the
 * libraries/fonts. Opening the card pauses the simulation; closing it
 * resumes playback only if it was playing before.
 */
import { PROJECT_CREDITS, MODEL_CREDITS, OTHER_CREDITS } from '../data/credits.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class CreditsCard {
  /**
   * @param {object} deps
   * @param {import('./EventBus.js').EventBus} deps.eventBus
   * @param {{ isPlaying: boolean, set: Function }} deps.state
   */
  constructor({ eventBus, state }) {
    this._state = state;
    this._resumeOnClose = false;
    this._button = document.getElementById('credits-button');
    this._overlay = document.getElementById('credits-overlay');
    this._card = document.getElementById('credits-card');
    this._render();
    this._button.addEventListener('click', (e) => {
      e.stopPropagation();
      this.isOpen ? this.close() : this.open();
    });
    this._overlay.addEventListener('click', (e) => {
      if (e.target === this._overlay) this.close();
    });
    this._card.querySelector('.credits-close').addEventListener('click', () => this.close());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) this.close();
    }, true);
    // Keep the tap that opens/closes the card from reaching the 3D scene.
    this._overlay.addEventListener('pointerdown', (e) => e.stopPropagation());
    this._eventBus = eventBus;
  }

  get isOpen() {
    return !this._overlay.hidden;
  }

  open() {
    this._resumeOnClose = this._state.isPlaying;
    if (this._state.isPlaying) this._state.set({ isPlaying: false });
    this._overlay.hidden = false;
    this._button.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => this._overlay.classList.add('is-visible'));
    this._card.querySelector('.credits-close').focus({ preventScroll: true });
  }

  close() {
    this._overlay.classList.remove('is-visible');
    this._button.setAttribute('aria-expanded', 'false');
    setTimeout(() => { this._overlay.hidden = true; }, 220);
    if (this._resumeOnClose) this._state.set({ isPlaying: true });
    this._resumeOnClose = false;
    this._button.focus({ preventScroll: true });
  }

  _render() {
    const people = PROJECT_CREDITS.map((p) => `
      <li class="credits-person">
        <span class="credits-role">${esc(p.role)}</span>
        <span class="credits-name">${esc(p.name)}</span>
        <span class="credits-note">${esc(p.note)}</span>
      </li>`).join('');
    const models = MODEL_CREDITS.map((m) => `
      <li>
        <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.model)}</a>
        <span class="credits-by">by ${esc(m.creator)}</span>
        <span class="credits-use">${esc(m.use)}</span>
      </li>`).join('');
    const other = OTHER_CREDITS.map((o) => `<li><span>${esc(o.item)}</span><span class="credits-use">${esc(o.note)}</span></li>`).join('');
    this._card.insertAdjacentHTML('beforeend', `
      <ul class="credits-people">${people}</ul>
      <h3>3D models <span class="credits-licence">CC BY 4.0</span></h3>
      <ul class="credits-models">${models}</ul>
      <h3>Libraries and fonts</h3>
      <ul class="credits-models">${other}</ul>
      <p class="credits-foot">Models were recoloured, resized and optimised for this simulation. Paused while open.</p>`);
  }
}
