import { CHANNEL_GAIN_BOOST, DEFAULT_AUDIO_MIX } from './audioConfig';

export type AudioChannel = 'ambience' | 'sfx' | 'ui' | 'music' | 'cinematic';

export interface AudioMixSettings {
  masterVolume: number;
  ambienceVolume: number;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
}

class SplitAudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private cinematicGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private bufferCache = new Map<string, AudioBuffer | null>();
  private inflightLoads = new Map<string, Promise<AudioBuffer | null>>();
  private loadGeneration = 0;

  private isUnlocked = false;
  private isTabHidden = false;
  private settings: AudioMixSettings = { ...DEFAULT_AUDIO_MIX };

  private musicDuck = 1.0;
  private ambienceDuck = 1.0;
  private stateListeners = new Set<() => void>();
  private playbackGeneration = 0;
  private activeSources = new Set<AudioScheduledSourceNode>();
  private loopPositions = new Map<string, number>();

  trackTransientSource(source: AudioScheduledSourceNode) {
    this.activeSources.add(source);
    source.addEventListener('ended', () => {
      this.activeSources.delete(source);
      source.disconnect();
    }, { once: true });
  }

  subscribeState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => { this.stateListeners.delete(listener); };
  }

  getContext(): AudioContext | null {
    return this.ctx;
  }

  getIsUnlocked(): boolean {
    return !this.isTabHidden && this.isUnlocked && this.ctx !== null && this.ctx.state === 'running';
  }

  getNoiseBuffer(): AudioBuffer | null {
    return this.noiseBuffer;
  }

  getChannelInput(channel: AudioChannel): AudioNode | null {
    if (!this.ctx) return null;
    switch (channel) {
      case 'ambience':
        return this.ambienceFilter ?? this.ambienceGain;
      case 'sfx':
        return this.sfxGain;
      case 'ui':
        return this.uiGain;
      case 'music':
        return this.musicFilter ?? this.musicGain;
      case 'cinematic':
        return this.cinematicGain;
    }
  }

  /**
   * Lazily initializes and resumes the single AudioContext on user gesture.
   */
  unlock(): Promise<boolean> {
    if (typeof window === 'undefined' || this.isTabHidden) return Promise.resolve(false);
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return Promise.resolve(false);

    try {
      if (!this.ctx) {
        // Feature-detected: iOS can otherwise route Web Audio as ambient audio.
        try {
          const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
          if (session) session.type = 'playback';
        } catch { /* Older browsers do not expose AudioSession. */ }
        this.ctx = new AudioCtx();
        this.setupGraph(this.ctx);
        const context = this.ctx;
        context.onstatechange = () => {
          if (this.ctx !== context) return;
          this.isUnlocked = context.state === 'running';
          for (const listener of this.stateListeners) listener();
        };
      }
      const ctx = this.ctx;
      // Invoke resume AND a silent buffer synchronously in the trusted event stack.
      // Do not reuse a pending autoplay resume promise: a later tap must try again.
      // Any non-running state includes WebKit's "interrupted" state.
      const resumed = ctx.state === 'running' ? Promise.resolve() : ctx.resume();
      const pulse = ctx.createBufferSource();
      pulse.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      pulse.connect(ctx.destination);
      this.trackTransientSource(pulse);
      pulse.start();
      this.isUnlocked = ctx.state === 'running';
      this.applyMix();
      // Safari may leave resume() pending until a gesture rather than reject it.
      return new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          resolve(this.ctx === ctx && this.getIsUnlocked());
        };
        const timer = setTimeout(finish, 800);
        void resumed.then(finish, finish);
      });
    } catch {
      return Promise.resolve(false);
    }
  }

  getIsSupported(): boolean {
    return typeof window !== 'undefined' && Boolean(window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  }

  private setupGraph(ctx: AudioContext) {
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -6;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.15;
    this.compressor.connect(ctx.destination);

    this.masterGain = ctx.createGain();
    this.masterGain.connect(this.compressor);

    this.ambienceGain = ctx.createGain();
    this.ambienceFilter = ctx.createBiquadFilter();
    this.ambienceFilter.type = 'lowpass';
    this.ambienceFilter.frequency.value = 18000;
    this.ambienceFilter.connect(this.ambienceGain);
    this.ambienceGain.connect(this.masterGain);

    this.sfxGain = ctx.createGain();
    this.sfxGain.connect(this.masterGain);

    this.uiGain = ctx.createGain();
    this.uiGain.connect(this.masterGain);

    this.musicGain = ctx.createGain();
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 18000;
    this.musicFilter.connect(this.musicGain);
    this.musicGain.connect(this.masterGain);

    this.cinematicGain = ctx.createGain();
    this.cinematicGain.connect(this.masterGain);

    // Pre-generate 3-second seamless pink-tinted noise buffer
    const length = Math.floor(ctx.sampleRate * 3);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11;
    }
    this.noiseBuffer = buffer;
  }

  syncSettings(next: AudioMixSettings) {
    this.settings = { ...next };
    this.applyMix();
  }

  setTabHidden(hidden: boolean) {
    if (hidden !== this.isTabHidden) this.playbackGeneration += 1;
    this.isTabHidden = hidden;
    this.applyMix();
    if (hidden && this.ctx && this.ctx.state !== 'closed') {
      for (const source of this.activeSources) {
        try { source.stop(); source.disconnect(); } catch { /* Already ended. */ }
      }
      this.activeSources.clear();
      void this.ctx.suspend().catch(() => {});
    }
  }

  /**
   * Smoothly adjusts music/ambience ducking and low-pass filtering for game states
   * (menu, active gameplay, paused, or future cinematic cutscenes).
   */
  setAudioSceneState(mode: 'menu' | 'playing' | 'paused' | 'result' | 'cinematic') {
    if (!this.ctx || !this.ambienceFilter || !this.musicFilter) return;
    const now = this.ctx.currentTime;

    if (mode === 'menu') {
      this.musicDuck = 1.0;
      this.ambienceDuck = 0.9;
      this.ambienceFilter.frequency.setTargetAtTime(16000, now, 0.2);
      this.musicFilter.frequency.setTargetAtTime(16000, now, 0.2);
    } else if (mode === 'playing') {
      this.musicDuck = 0.56;
      this.ambienceDuck = 1.0;
      this.ambienceFilter.frequency.setTargetAtTime(18000, now, 0.2);
      this.musicFilter.frequency.setTargetAtTime(9000, now, 0.25);
    } else if (mode === 'paused') {
      this.musicDuck = 0.24;
      this.ambienceDuck = 0.42;
      this.ambienceFilter.frequency.setTargetAtTime(950, now, 0.18);
      this.musicFilter.frequency.setTargetAtTime(1100, now, 0.18);
    } else if (mode === 'result') {
      this.musicDuck = 0.72;
      this.ambienceDuck = 0.65;
      this.ambienceFilter.frequency.setTargetAtTime(6000, now, 0.25);
      this.musicFilter.frequency.setTargetAtTime(16000, now, 0.2);
    } else {
      // Cinematic cutscene hook (Phase 08+)
      this.musicDuck = 0.85;
      this.ambienceDuck = 0.55;
      this.ambienceFilter.frequency.setTargetAtTime(4200, now, 0.25);
      this.musicFilter.frequency.setTargetAtTime(16000, now, 0.25);
    }

    this.applyMix();
  }

  private applyMix() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const effectiveMaster =
      this.settings.muted || this.isTabHidden
        ? 0
        : this.settings.masterVolume * CHANNEL_GAIN_BOOST.master;

    this.masterGain.gain.cancelScheduledValues(now);
    if (this.isTabHidden) this.masterGain.gain.setValueAtTime(0, now);
    else this.masterGain.gain.setTargetAtTime(effectiveMaster, now, 0.05);
    this.ambienceGain?.gain.setTargetAtTime(
      this.settings.ambienceVolume * this.ambienceDuck * CHANNEL_GAIN_BOOST.ambience,
      now,
      0.08,
    );
    this.sfxGain?.gain.setTargetAtTime(
      this.settings.sfxVolume * CHANNEL_GAIN_BOOST.sfx,
      now,
      0.04,
    );
    this.uiGain?.gain.setTargetAtTime(
      this.settings.sfxVolume * 0.78 * CHANNEL_GAIN_BOOST.ui,
      now,
      0.04,
    );
    this.musicGain?.gain.setTargetAtTime(
      this.settings.musicVolume * this.musicDuck * CHANNEL_GAIN_BOOST.music,
      now,
      0.12,
    );
    this.cinematicGain?.gain.setTargetAtTime(
      this.settings.sfxVolume * CHANNEL_GAIN_BOOST.cinematic,
      now,
      0.05,
    );
  }

  /**
   * Loads and caches an MP3 AudioBuffer, returning null gracefully if missing.
   */
  async loadAudioBuffer(url: string): Promise<AudioBuffer | null> {
    if (this.bufferCache.has(url)) {
      return this.bufferCache.get(url) ?? null;
    }
    const existing = this.inflightLoads.get(url);
    if (existing) return existing;

    const loadGeneration = this.loadGeneration;
    const promise = (async () => {
      const ctx = this.ctx;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch(url, { signal: controller.signal });
        const contentType = res.headers.get('content-type') ?? '';
        if (!res.ok || contentType.includes('text/html')) {
          console.warn(`[SPLIT audio] Could not load ${url}: HTTP ${res.status}, ${contentType}`);
          return null;
        }
        const arr = await res.arrayBuffer();
        if (!ctx || this.ctx !== ctx || arr.byteLength < 64) {
          return null;
        }
        const decoded = await ctx.decodeAudioData(arr);
        if (this.ctx !== ctx) return null;
        this.bufferCache.set(url, decoded);
        return decoded;
      } catch (error) {
        console.warn(`[SPLIT audio] Could not fetch/decode ${url}`, error);
        return null;
      } finally {
        clearTimeout(timeout);
        if (this.loadGeneration === loadGeneration) this.inflightLoads.delete(url);
      }
    })();

    this.inflightLoads.set(url, promise);
    return promise;
  }

  /**
   * Plays a cached/loaded MP3 one-shot if available; returns false if missing.
   */
  async playBufferOneShot(
    url: string,
    channel: AudioChannel,
    pos: readonly [number, number, number] | null = null,
    gainVal = 1.0,
  ): Promise<boolean> {
    if (!this.ctx || !this.getIsUnlocked()) return false;
    const generation = this.playbackGeneration;
    const context = this.ctx;
    const buffer = await this.loadAudioBuffer(url);
    // A cancelled event is handled, not a missing asset needing a procedural fallback.
    if (this.ctx !== context || generation !== this.playbackGeneration) return true;
    if (!buffer || !this.getIsUnlocked()) return false;

    const dest = pos ? this.createSpatialNode(channel, pos) : this.getChannelInput(channel);
    if (!dest) return false;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    gain.connect(dest);
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      src.disconnect();
      gain.disconnect();
      if (pos && dest !== this.getChannelInput(channel)) dest.disconnect();
    };
    src.start();
    return true;
  }

  /**
   * Starts a looping MP3 track with smooth fade-in; returns a stop handle or null if missing.
   */
  async startBufferLoop(
    url: string,
    channel: AudioChannel,
    pos: readonly [number, number, number] | null = null,
    gainVal = 1.0,
    fadeInSec = 0.6,
  ): Promise<{ stop: (fadeOutSec?: number) => void } | null> {
    if (!this.ctx || !this.getIsUnlocked()) return null;
    const generation = this.playbackGeneration;
    const context = this.ctx;
    const buffer = await this.loadAudioBuffer(url);
    if (!buffer || this.ctx !== context || generation !== this.playbackGeneration || !this.getIsUnlocked()) return null;

    const dest = pos ? this.createSpatialNode(channel, pos) : this.getChannelInput(channel);
    if (!dest) return null;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const positionKey = `${channel}:${url}`;
    const offset = (this.loopPositions.get(positionKey) ?? 0) % buffer.duration;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + Math.max(0.05, fadeInSec));

    src.connect(gain);
    gain.connect(dest);
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      src.disconnect();
      gain.disconnect();
      if (pos && dest !== this.getChannelInput(channel)) dest.disconnect();
    };
    src.start(now, offset);

    let stopped = false;
    return {
      stop: (fadeOutSec = 0.5) => {
        if (stopped) return;
        stopped = true;
        try {
          const t = ctx.currentTime;
          this.loopPositions.set(positionKey, (offset + Math.max(0, t - now)) % buffer.duration);
          if (fadeOutSec <= 0) {
            gain.gain.cancelScheduledValues(t);
            gain.gain.setValueAtTime(0, t);
            src.stop();
            src.disconnect();
            gain.disconnect();
            return;
          }
          gain.gain.cancelScheduledValues(t);
          gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
          gain.gain.linearRampToValueAtTime(0.0001, t + Math.max(0.05, fadeOutSec));
          src.stop(t + Math.max(0.06, fadeOutSec) + 0.05);
        } catch {
          // Ignore already stopped
        }
      },
    };
  }

  /**
   * Creates a spatial PannerNode routed to the given channel, with graceful fallback.
   */
  createSpatialNode(
    channel: AudioChannel,
    position: readonly [number, number, number],
  ): AudioNode | null {
    const dest = this.getChannelInput(channel);
    if (!this.ctx || !dest) return null;

    if (typeof this.ctx.createPanner === 'function') {
      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 1.6;
      panner.maxDistance = 18;
      panner.rolloffFactor = 0.7;
      if (panner.positionX) {
        panner.positionX.value = position[0];
        panner.positionY.value = position[1];
        panner.positionZ.value = position[2];
      } else {
        panner.setPosition(position[0], position[1], position[2]);
      }
      panner.connect(dest);
      return panner;
    }

    return dest;
  }

  /**
   * Synchronizes the Web Audio listener with the active Three.js camera.
   */
  updateListener(
    pos: readonly [number, number, number],
    fwd: readonly [number, number, number],
    up: readonly [number, number, number],
  ) {
    if (!this.ctx || !this.isUnlocked) return;
    const listener = this.ctx.listener;
    if (!listener) return;

    if (listener.positionX) {
      const now = this.ctx.currentTime;
      listener.positionX.setTargetAtTime(pos[0], now, 0.05);
      listener.positionY.setTargetAtTime(pos[1], now, 0.05);
      listener.positionZ.setTargetAtTime(pos[2], now, 0.05);
      listener.forwardX.setTargetAtTime(fwd[0], now, 0.05);
      listener.forwardY.setTargetAtTime(fwd[1], now, 0.05);
      listener.forwardZ.setTargetAtTime(fwd[2], now, 0.05);
      listener.upX.setTargetAtTime(up[0], now, 0.05);
      listener.upY.setTargetAtTime(up[1], now, 0.05);
      listener.upZ.setTargetAtTime(up[2], now, 0.05);
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(pos[0], pos[1], pos[2]);
      listener.setOrientation(fwd[0], fwd[1], fwd[2], up[0], up[1], up[2]);
    }
  }

  dispose() {
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.isUnlocked = false;
    this.isTabHidden = false;
    this.playbackGeneration += 1;
    this.activeSources.clear();
    this.loopPositions.clear();
    this.bufferCache.clear();
    this.loadGeneration += 1;
    this.inflightLoads.clear();
    this.noiseBuffer = null;
  }
}

export const audioManager = new SplitAudioManager();
