import { audioManager } from './audioManager';
import { AUDIO_PATHS } from './audioConfig';

class ClassroomAmbienceEngine {
  private isRunning = false;
  private generation = 0;
  private stopFns: Array<(immediate?: boolean) => void> = [];
  private timers: Set<ReturnType<typeof setTimeout>> = new Set();

  start() {
    if (this.isRunning) return;
    const ctx = audioManager.getContext();
    const noise = audioManager.getNoiseBuffer();
    if (!ctx || !noise || !audioManager.getIsUnlocked()) return;

    this.isRunning = true;
    const token = ++this.generation;

    // Try MP3 layers first; fall back per-layer to boosted procedural ambience
    void this.startLayerWithFallback(token, AUDIO_PATHS.ambience.classroom, null, 0.42, () => {
      this.startLoopNode(ctx, noise, 'ambience', [0, 1.6, 0], 380, 'lowpass', 0.11);
    });
    void this.startLayerWithFallback(token, AUDIO_PATHS.ambience.ceilingFan, [-0.6, 3.16, -2.1], 0.36, () => {
      this.startFanLoop(ctx, [-0.6, 3.16, -2.1], 58);
      this.startFanLoop(ctx, [1.4, 3.16, 0.2], 61);
    });
    void this.startLayerWithFallback(token, AUDIO_PATHS.ambience.wind, [-4.5, 1.85, -0.5], 0.35, () => {
      this.startBreezeLoop(ctx, noise, [-4.5, 1.85, -0.5]);
    });
    void this.startLayerWithFallback(token, AUDIO_PATHS.ambience.chatter, [3.8, 1.5, -5.8], 0.32, () => {
      this.startChatterLoop(ctx, noise, [3.8, 1.5, -5.8]);
    });
    void this.startLayerWithFallback(token, AUDIO_PATHS.ambience.birds, [-5.2, 2.4, -0.8], 0.34, () => {
      this.scheduleBirdCalls();
    });

    // Occasional distant traditional school bell
    this.scheduleSchoolBell();
  }

  private async startLayerWithFallback(
    token: number,
    url: string,
    pos: readonly [number, number, number] | null,
    gainVal: number,
    fallback: () => void,
  ) {
    const handle = await audioManager.startBufferLoop(url, 'ambience', pos, gainVal, 0.9);
    if (!this.isRunning || this.generation !== token) {
      handle?.stop(0);
      return;
    }
    if (handle) {
      this.stopFns.push((immediate) => handle.stop(immediate ? 0 : 0.4));
    } else {
      fallback();
    }
  }

  private startLoopNode(
    ctx: AudioContext,
    buffer: AudioBuffer,
    channel: 'ambience',
    pos: [number, number, number],
    freq: number,
    filterType: BiquadFilterType,
    gainVal: number,
  ) {
    const dest = audioManager.createSpatialNode(channel, pos);
    if (!dest) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;

    const gain = ctx.createGain();
    gain.gain.value = gainVal;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(0, Math.random() * 2);

    this.stopFns.push(() => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped
      }
    });
  }

  private startFanLoop(ctx: AudioContext, pos: [number, number, number], baseHz: number) {
    const dest = audioManager.createSpatialNode('ambience', pos);
    if (!dest) return;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = baseHz;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = baseHz * 2;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 3.1;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.008;

    const fanGain = ctx.createGain();
    fanGain.gain.value = 0.062;

    const g2 = ctx.createGain();
    g2.gain.value = 0.018;

    lfo.connect(lfoGain);
    lfoGain.connect(fanGain.gain);

    osc.connect(fanGain);
    osc2.connect(g2);
    g2.connect(fanGain);
    fanGain.connect(dest);

    osc.start();
    osc2.start();
    lfo.start();

    this.stopFns.push(() => {
      try {
        osc.stop();
        osc2.stop();
        lfo.stop();
      } catch {
        // Ignore
      }
    });
  }

  private startBreezeLoop(
    ctx: AudioContext,
    buffer: AudioBuffer,
    pos: [number, number, number],
  ) {
    const dest = audioManager.createSpatialNode('ambience', pos);
    if (!dest) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 780;
    filter.Q.value = 0.9;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.028;

    const gain = ctx.createGain();
    gain.gain.value = 0.045;

    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    src.start(0, Math.random() * 2);
    lfo.start();

    this.stopFns.push(() => {
      try {
        src.stop();
        lfo.stop();
      } catch {
        // Ignore
      }
    });
  }

  private startChatterLoop(
    ctx: AudioContext,
    buffer: AudioBuffer,
    pos: [number, number, number],
  ) {
    const dest = audioManager.createSpatialNode('ambience', pos);
    if (!dest) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 540;
    filter.Q.value = 1.6;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.22;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.015;

    const gain = ctx.createGain();
    gain.gain.value = 0.028;

    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    src.start(0, Math.random() * 2);
    lfo.start();

    this.stopFns.push(() => {
      try {
        src.stop();
        lfo.stop();
      } catch {
        // Ignore
      }
    });
  }

  private scheduleBirdCalls() {
    if (!this.isRunning) return;
    const delay = 4500 + Math.random() * 7500;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.isRunning) return;
      this.playTropicalBird();
      this.scheduleBirdCalls();
    }, delay);
    this.timers.add(timer);
  }

  private playTropicalBird() {
    const ctx = audioManager.getContext();
    if (!ctx || !audioManager.getIsUnlocked()) return;
    const z = -2.5 + Math.random() * 4.5;
    const dest = audioManager.createSpatialNode('ambience', [-5.8, 2.4, z]);
    if (!dest) return;

    const now = ctx.currentTime;
    const notes = 2 + Math.floor(Math.random() * 2);
    const baseFreq = 1950 + Math.random() * 650;

    for (let i = 0; i < notes; i++) {
      const t = now + i * 0.22;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * (1 + i * 0.08), t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * (1.28 + i * 0.08), t + 0.09);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.94, t + 0.16);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.028, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);

      osc.connect(g);
      g.connect(dest);
      audioManager.trackTransientSource(osc);
      osc.start(t);
      osc.stop(t + 0.19);
    }
  }

  private scheduleSchoolBell() {
    if (!this.isRunning) return;
    const delay = 36000 + Math.random() * 32000;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.isRunning) return;
      this.playDistantBell();
      this.scheduleSchoolBell();
    }, delay);
    this.timers.add(timer);
  }

  private playDistantBell() {
    const pos: [number, number, number] = [4.5, 2.2, -7.2];
    void audioManager.playBufferOneShot(AUDIO_PATHS.ambience.schoolBell, 'ambience', pos, 0.42).then((played) => {
      if (played) return;
      const ctx = audioManager.getContext();
      if (!ctx || !audioManager.getIsUnlocked()) return;
      const dest = audioManager.createSpatialNode('ambience', pos);
      if (!dest) return;

      const now = ctx.currentTime;
      const partials = [615, 1248, 1890];
      const rings = 2;

      for (let r = 0; r < rings; r++) {
        const t = now + r * 0.42;
        partials.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;

          const g = ctx.createGain();
          const peak = 0.04 / (idx + 1);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(peak, t + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);

          osc.connect(g);
          g.connect(dest);
          audioManager.trackTransientSource(osc);
          osc.start(t);
          osc.stop(t + 1.2);
        });
      }
    });
  }

  stop(immediate = false) {
    this.isRunning = false;
    this.generation += 1;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const fn of this.stopFns) fn(immediate);
    this.stopFns = [];
  }
}

export const classroomAmbience = new ClassroomAmbienceEngine();
