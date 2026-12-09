import { audioManager } from './audioManager';
import { AUDIO_PATHS } from './audioConfig';
import { FUTURE_HAND_ANCHORS, DESK_DIMENSIONS } from '../game/types';
import type { HandId } from '../game/rules';

const HAND_POS_BY_ID: Record<HandId, readonly [number, number, number]> = {
  'player-left': FUTURE_HAND_ANCHORS[0].position,
  'player-right': FUTURE_HAND_ANCHORS[1].position,
  'opponent-left': FUTURE_HAND_ANCHORS[2].position,
  'opponent-right': FUTURE_HAND_ANCHORS[3].position,
};

function playFilteredNoise(
  channel: 'sfx' | 'ui',
  pos: readonly [number, number, number] | null,
  freq: number,
  q: number,
  duration: number,
  gainPeak: number,
  attack = 0.008,
) {
  const ctx = audioManager.getContext();
  const noise = audioManager.getNoiseBuffer();
  if (!ctx || !noise || !audioManager.getIsUnlocked()) return;

  const dest = pos
    ? audioManager.createSpatialNode(channel, pos)
    : audioManager.getChannelInput(channel);
  if (!dest) return;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(gainPeak, now + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(g);
  g.connect(dest);

  audioManager.trackTransientSource(src);
  src.start(now, Math.random() * 2, duration + 0.02);
  src.stop(now + duration + 0.03);
}

/**
 * Subtle sleeve/hand movement sound on hand selection.
 */
export function playHandSelectSfx(handId: HandId) {
  const pos = HAND_POS_BY_ID[handId];
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.select, 'sfx', pos, 0.85).then((played) => {
    if (!played) {
      playFilteredNoise('sfx', pos, 920 + Math.random() * 140, 1.4, 0.065, 0.09, 0.01);
    }
  });
}

/**
 * Restrained fabric/sleeve brush during physical hand approach or split movement.
 */
export function playSleeveMoveSfx(handId: HandId) {
  const pos = HAND_POS_BY_ID[handId];
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.sleeveMove, 'sfx', pos, 0.78).then((played) => {
    if (!played) {
      playFilteredNoise('sfx', pos, 760 + Math.random() * 120, 1.1, 0.14, 0.1, 0.025);
    }
  });
}

/**
 * Realistic skin-to-skin finger tap at the exact moment of physical attack contact.
 */
export function playAttackContactSfx(targetId: HandId) {
  const pos = HAND_POS_BY_ID[targetId];
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.attack, 'sfx', pos, 1.0).then((played) => {
    if (played) return;
    const ctx = audioManager.getContext();
    if (!ctx || !audioManager.getIsUnlocked()) return;
    const dest = audioManager.createSpatialNode('sfx', pos);
    if (!dest) return;

    const now = ctx.currentTime;
    const pitchVar = 0.92 + Math.random() * 0.16;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 * pitchVar, now);
    osc.frequency.exponentialRampToValueAtTime(62 * pitchVar, now + 0.055);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(0.38, now + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

    osc.connect(bodyGain);
    bodyGain.connect(dest);
    audioManager.trackTransientSource(osc);
    osc.start(now);
    osc.stop(now + 0.08);

    playFilteredNoise('sfx', pos, 1280 * pitchVar, 1.3, 0.035, 0.22, 0.002);
  });
}

/**
 * Natural two-palm contact sound at the exact moment palms meet during an equal split.
 */
export function playSplitPalmContactSfx(seat: 'near' | 'far') {
  const pos: [number, number, number] = [0, DESK_DIMENSIONS.topY + 0.07, seat === 'near' ? 0.21 : -0.21];
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.split, 'sfx', pos, 1.0).then((played) => {
    if (played) return;
    const ctx = audioManager.getContext();
    if (!ctx || !audioManager.getIsUnlocked()) return;
    const dest = audioManager.createSpatialNode('sfx', pos);
    if (!dest) return;

    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(122, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.075);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    osc.connect(g);
    g.connect(dest);
    audioManager.trackTransientSource(osc);
    osc.start(now);
    osc.stop(now + 0.1);

    playFilteredNoise('sfx', pos, 980, 1.1, 0.055, 0.24, 0.003);
  });
}

/**
 * Subtle muted knuckle-close / fist settle sound on hand elimination.
 */
export function playHandEliminatedSfx(handId: HandId) {
  const pos = HAND_POS_BY_ID[handId];
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.handEliminated, 'sfx', pos, 0.95).then((played) => {
    if (played) return;
    const ctx = audioManager.getContext();
    if (!ctx || !audioManager.getIsUnlocked()) return;
    const dest = audioManager.createSpatialNode('sfx', pos);
    if (!dest) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(g);
    g.connect(dest);
    audioManager.trackTransientSource(osc);
    osc.start(now);
    osc.stop(now + 0.12);

    playFilteredNoise('sfx', pos, 620, 1.5, 0.08, 0.09, 0.01);
  });
}

/**
 * Subtle wooden desk settle sound when a hand returns onto the tabletop.
 */
export function playDeskContactSfx(handId: HandId) {
  const pos = HAND_POS_BY_ID[handId];
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.deskContact, 'sfx', pos, 0.85).then((played) => {
    if (played) return;
    const ctx = audioManager.getContext();
    if (!ctx || !audioManager.getIsUnlocked()) return;
    const dest = audioManager.createSpatialNode('sfx', pos);
    if (!dest) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.045);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(g);
    g.connect(dest);
    audioManager.trackTransientSource(osc);
    osc.start(now);
    osc.stop(now + 0.065);
  });
}

/**
 * Quiet, restrained feedback for prohibited actions (e.g. 4-vs-4).
 */
export function playInvalidActionSfx() {
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.invalidMove, 'sfx', null, 0.8).then((played) => {
    if (played) return;
    const ctx = audioManager.getContext();
    const dest = audioManager.getChannelInput('sfx');
    if (!ctx || !dest || !audioManager.getIsUnlocked()) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(130, now + 0.05);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    osc.connect(g);
    g.connect(dest);
    audioManager.trackTransientSource(osc);
    osc.start(now);
    osc.stop(now + 0.07);
  });
}

/**
 * Tactile, restrained wooden/chalk interface click.
 */
export function playUiClickSfx(kind: 'primary' | 'secondary' | 'toggle' = 'secondary') {
  void audioManager.playBufferOneShot(AUDIO_PATHS.sfx.buttonClick, 'ui', null, 0.85).then((played) => {
    if (played) return;
    const ctx = audioManager.getContext();
    const dest = audioManager.getChannelInput('ui');
    if (!ctx || !dest || !audioManager.getIsUnlocked()) return;

    const now = ctx.currentTime;
    const baseFreq = kind === 'primary' ? 460 : kind === 'toggle' ? 540 : 390;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.56, now + 0.025);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(kind === 'primary' ? 0.16 : 0.12, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(g);
    g.connect(dest);
    audioManager.trackTransientSource(osc);
    osc.start(now);
    osc.stop(now + 0.04);
  });
}
