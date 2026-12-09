import { audioManager } from './audioManager';
import { AUDIO_PATHS } from './audioConfig';

// Warm nostalgic pentatonic / Kalyani-inspired frequencies (C4, D4, E4, G4, A4, B4, D5)
const MOTIF_NOTES = [261.63, 293.66, 329.63, 392.0, 440.0, 493.88, 587.33];
const PROGRESSION = [
  [0, 2, 4, 5],
  [1, 3, 4, 6],
  [0, 2, 3, 4],
  [1, 2, 4, 5],
];

export type MusicMode = 'menu' | 'gameplay';

class BackgroundMusicEngine {
  private isRunning = false;
  private mode: MusicMode = 'menu';
  private generation = 0;
  private activeLoopStop: ((fadeOutSec?: number) => void) | null = null;
  private stepTimer: ReturnType<typeof setTimeout> | null = null;
  private barIndex = 0;
  private noteIndex = 0;

  start(initialMode: MusicMode = this.mode) {
    if (this.isRunning) return;
    if (!audioManager.getIsUnlocked()) return;
    this.isRunning = true;
    this.mode = initialMode;
    // void this.activateTrack(initialMode);
  }

  setMode(nextMode: MusicMode) {
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    if (!this.isRunning || !audioManager.getIsUnlocked()) return;
    // void this.activateTrack(nextMode);
  }

  // private async activateTrack(targetMode: MusicMode) {
  //   const token = ++this.generation;
  //   this.stopProcedural();
  //   if (this.activeLoopStop) {
  //     this.activeLoopStop(0.75);
  //     this.activeLoopStop = null;
  //   }

  //   const url = targetMode === 'menu' ? AUDIO_PATHS.music.menu : AUDIO_PATHS.music.gameplay;
  //   const handle = await audioManager.startBufferLoop(url, 'music', null, 0.72, 0.85);
  //   if (!this.isRunning || this.generation !== token) {
  //     handle?.stop(0);
  //     return;
  //   }

  //   if (handle) {
  //     this.activeLoopStop = handle.stop;
  //   } else {
  //     // Fallback to nostalgic procedural motif when MP3 is not present
  //     this.scheduleNextNote(250);
  //   }
  // }

  private stopProcedural() {
    if (this.stepTimer !== null) {
      clearTimeout(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private scheduleNextNote(delayMs: number) {
    if (!this.isRunning) return;
    this.stopProcedural();
    this.stepTimer = setTimeout(() => {
      this.stepTimer = null;
      if (!this.isRunning) return;
      this.playNextMotifNote();
      const nextDelay = this.noteIndex === 0 ? 1550 : 950 + Math.random() * 250;
      this.scheduleNextNote(nextDelay);
    }, delayMs);
  }

  private playNextMotifNote() {
    const ctx = audioManager.getContext();
    const dest = audioManager.getChannelInput('music');
    if (!ctx || !dest || !audioManager.getIsUnlocked()) return;

    const chord = PROGRESSION[this.barIndex % PROGRESSION.length];
    const freq = MOTIF_NOTES[chord[this.noteIndex % chord.length]];
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;

    const harmonic = ctx.createOscillator();
    harmonic.type = 'triangle';
    harmonic.frequency.value = freq * 2;

    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.1;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.135, now + 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);

    osc.connect(env);
    harmonic.connect(harmGain);
    harmGain.connect(env);
    env.connect(dest);

    audioManager.trackTransientSource(osc);
    osc.start(now);
    audioManager.trackTransientSource(harmonic);
    harmonic.start(now);
    osc.stop(now + 2.0);
    harmonic.stop(now + 2.0);

    this.noteIndex += 1;
    if (this.noteIndex >= chord.length) {
      this.noteIndex = 0;
      this.barIndex = (this.barIndex + 1) % PROGRESSION.length;
    }
  }

  playResultCue(outcome: 'won' | 'lost' | 'draw') {
    const url =
      outcome === 'won'
        ? AUDIO_PATHS.music.victory
        : outcome === 'lost'
          ? AUDIO_PATHS.music.defeat
          : AUDIO_PATHS.sfx.draw;
    const channel = outcome === 'draw' ? 'sfx' : 'music';

    void audioManager.playBufferOneShot(url, channel, null, 0.9).then((played) => {
      if (played) return;
      const ctx = audioManager.getContext();
      const dest = audioManager.getChannelInput('music');
      if (!ctx || !dest || !audioManager.getIsUnlocked()) return;

      const now = ctx.currentTime;
      const notes =
        outcome === 'won'
          ? [523.25, 659.25, 783.99, 987.77]
          : outcome === 'lost'
            ? [440.0, 392.0, 329.63]
            : [293.66, 440.0, 329.63];

      const step = outcome === 'won' ? 0.14 : 0.22;

      notes.forEach((freq, i) => {
        const t = now + i * step;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(outcome === 'won' ? 0.22 : 0.17, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);

        osc.connect(g);
        g.connect(dest);
        audioManager.trackTransientSource(osc);
        osc.start(t);
        osc.stop(t + 1.5);
      });
    });
  }

  stop(immediate = false) {
    this.isRunning = false;
    this.generation += 1;
    this.stopProcedural();
    if (this.activeLoopStop) {
      this.activeLoopStop(immediate ? 0 : 0.35);
      this.activeLoopStop = null;
    }
  }
}

export const backgroundMusic = new BackgroundMusicEngine();
