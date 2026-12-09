import type { AudioMixSettings } from './audioManager';

/**
 * Centralized MP3 asset paths under `public/audio/`.
 * Replacing any file on disk with the same filename requires zero code changes.
 */
export const AUDIO_PATHS = {
  music: {
    menu: '/audio/music/menu.mp3',
    gameplay: '/audio/music/gameplay.mp3',
    victory: '/audio/music/victory.mp3',
    defeat: '/audio/music/defeat.mp3',
  },
  ambience: {
    classroom: '/audio/ambience/classroom.mp3',
    chatter: '/audio/ambience/classroom-chatter.mp3',
    ceilingFan: '/audio/ambience/ceiling-fan.mp3',
    birds: '/audio/ambience/birds.mp3',
    wind: '/audio/ambience/wind.mp3',
    schoolBell: '/audio/ambience/school-bell.mp3',
  },
  sfx: {
    attack: '/audio/sfx/attack.mp3',
    split: '/audio/sfx/split.mp3',
    select: '/audio/sfx/select.mp3',
    buttonClick: '/audio/sfx/button-click.mp3',
    handEliminated: '/audio/sfx/hand-eliminated.mp3',
    invalidMove: '/audio/sfx/invalid-move.mp3',
    draw: '/audio/sfx/draw.mp3',
    sleeveMove: '/audio/sfx/sleeve-move.mp3',
    deskContact: '/audio/sfx/desk-contact.mp3',
  },
} as const;

export const DEFAULT_AUDIO_MIX: AudioMixSettings = {
  masterVolume: 0.85,
  ambienceVolume: 0.72,
  sfxVolume: 0.9,
  musicVolume: 0.55,
  muted: false,
};

/**
 * Per-channel gain multipliers (paired with a master DynamicsCompressorNode
 * to keep sounds clearly audible on desktop & mobile without clipping).
 */
export const CHANNEL_GAIN_BOOST = {
  master: 1.35,
  ambience: 1.75,
  sfx: 1.9,
  ui: 1.65,
  music: 1.8,
  cinematic: 1.85,
} as const;
