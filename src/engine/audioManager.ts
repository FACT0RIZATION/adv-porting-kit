/**
 * Audio manager supporting real asset URLs (.ogg/.mp3/.wav) and
 * Web Audio API synthesized cues for `mock://` assets.
 */
import { assetUrl } from './assetUrl';

class AudioManager {
  private ctx: AudioContext | null = null;
  private bgmEl: HTMLAudioElement | null = null;
  private fadingBgmEl: HTMLAudioElement | null = null;
  private voiceEl: HTMLAudioElement | null = null;
  private seEls = new Set<HTMLAudioElement>();
  private currentBgmAsset: string | null = null;
  private mockBgmTimer: number | null = null;

  private bgmVol = 0.6;
  private seVol = 0.75;
  private voiceVol = 0.85;
  private bgmLoop = true;
  private bgmFadeTimer: number | null = null;
  private bgmLoopTimer: number | null = null;
  private bgmLoopOpts: { loopStart?: number; loopEnd?: number } | null = null;

  private clearBgmLoopWatcher() {
    if (this.bgmLoopTimer !== null) {
      clearInterval(this.bgmLoopTimer);
      this.bgmLoopTimer = null;
    }
  }

  setBgmLoop(loop: boolean) {
    this.bgmLoop = loop;
    if (this.bgmEl) {
      const hasCustom = this.hasCustomLoop(this.bgmLoopOpts);
      this.bgmEl.loop = loop && !hasCustom;
    }
  }

  private hasCustomLoop(opts?: { loopStart?: number; loopEnd?: number } | null): boolean {
    if (!opts) return false;
    return (
      (typeof opts.loopStart === 'number' && opts.loopStart > 0) ||
      (typeof opts.loopEnd === 'number' && opts.loopEnd > 0)
    );
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolumes(bgm: number, se: number, voice: number) {
    this.bgmVol = bgm;
    this.seVol = se;
    this.voiceVol = voice;
    if (this.bgmEl) this.bgmEl.volume = bgm;
    if (this.voiceEl) this.voiceEl.volume = voice;
    for (const el of this.seEls) {
      el.volume = se;
    }
  }

  private playTone(freq: number, durationSec: number, gainVal: number, type: OscillatorType = 'sine') {
    const ctx = this.ensureContext();
    if (!ctx || gainVal <= 0.001) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(gainVal * 0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSec);
  }

  /** 双轨交叉淡入淡出：旧曲淡出、新曲淡入，支持自定义 loopStart / loopEnd（秒）无缝循环 */
  playBgm(asset: string, fadeMs = 900, loopOpts?: { loopStart?: number; loopEnd?: number }) {
    if (this.currentBgmAsset === asset) return;
    const prev = this.bgmEl;
    const prevVol = prev ? prev.volume : 0;
    this.currentBgmAsset = asset;
    this.bgmLoopOpts = loopOpts ?? null;
    this.clearBgmLoopWatcher();

    if (this.bgmFadeTimer !== null) {
      clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = null;
    }
    if (this.fadingBgmEl) {
      this.fadingBgmEl.pause();
      this.fadingBgmEl.currentTime = 0;
      this.fadingBgmEl = null;
    }

    if (asset.startsWith('mock://')) {
      if (prev) { prev.pause(); prev.currentTime = 0; this.bgmEl = null; }
      // Gentle ambient chord pulse for mock BGM
      const notes = [261.63, 329.63, 392.0, 523.25];
      let step = 0;
      this.mockBgmTimer = window.setInterval(() => {
        this.playTone(notes[step % notes.length], 0.8, this.bgmVol * 0.4, 'triangle');
        step++;
      }, 1800);
      return;
    }

    const audio = new Audio(assetUrl(asset));
    const hasCustom = this.hasCustomLoop(loopOpts);
    const loopStart = Math.max(0, loopOpts?.loopStart ?? 0);
    const loopEnd = typeof loopOpts?.loopEnd === 'number' && loopOpts.loopEnd > loopStart ? loopOpts.loopEnd : null;
    audio.loop = this.bgmLoop && !hasCustom;
    audio.volume = 0;

    if (hasCustom) {
      // 高频轮询 loopEnd 并在曲尾回跳至 loopStart，跳过前奏实现无缝循环
      audio.addEventListener('ended', () => {
        if (this.bgmEl === audio && this.bgmLoop) {
          audio.currentTime = loopStart;
          audio.play().catch(() => {});
        }
      });
      if (loopEnd !== null) {
        this.bgmLoopTimer = window.setInterval(() => {
          if (this.bgmEl !== audio || !this.bgmLoop) return;
          if (audio.currentTime >= loopEnd - 0.025) {
            audio.currentTime = loopStart;
          }
        }, 20);
      }
    }

    audio.play().catch(() => {});
    this.bgmEl = audio;
    this.fadingBgmEl = prev;

    const step = 30;
    const total = Math.max(1, Math.round(fadeMs / step));
    let i = 0;
    this.bgmFadeTimer = window.setInterval(() => {
      i++;
      const k = Math.min(1, i / total);
      audio.volume = Math.min(1, this.bgmVol) * k;
      if (prev) prev.volume = prevVol * (1 - k);
      if (k >= 1) {
        if (this.bgmFadeTimer !== null) clearInterval(this.bgmFadeTimer);
        this.bgmFadeTimer = null;
        if (prev) {
          prev.pause();
          prev.currentTime = 0;
          if (this.fadingBgmEl === prev) this.fadingBgmEl = null;
        }
      }
    }, step);
  }

  stopBgm(fadeMs = 600) {
    this.currentBgmAsset = null;
    this.bgmLoopOpts = null;
    this.clearBgmLoopWatcher();
    if (this.mockBgmTimer !== null) {
      clearInterval(this.mockBgmTimer);
      this.mockBgmTimer = null;
    }
    const audio = this.bgmEl;
    this.bgmEl = null;
    if (!audio) return;
    if (fadeMs <= 0) {
      audio.pause();
      audio.currentTime = 0;
      return;
    }
    const v0 = audio.volume;
    const step = 30;
    const total = Math.max(1, Math.round(fadeMs / step));
    let i = 0;
    const timer = window.setInterval(() => {
      i++;
      audio.volume = v0 * (1 - Math.min(1, i / total));
      if (i >= total) {
        clearInterval(timer);
        audio.pause();
        audio.currentTime = 0;
      }
    }, step);
  }

  playSe(asset: string) {
    if (asset.startsWith('mock://')) {
      this.playTone(880, 0.28, this.seVol, 'sine');
      setTimeout(() => this.playTone(1174.66, 0.35, this.seVol, 'sine'), 90);
      return;
    }
    const audio = new Audio(assetUrl(asset));
    audio.volume = this.seVol;
    this.seEls.add(audio);
    const cleanup = () => this.seEls.delete(audio);
    audio.addEventListener('ended', cleanup, { once: true });
    audio.addEventListener('error', cleanup, { once: true });
    audio.play().catch(cleanup);
  }

  stopSe() {
    for (const el of this.seEls) {
      el.pause();
      el.currentTime = 0;
    }
    this.seEls.clear();
  }

  playVoice(asset: string, charaId?: string, mutedCharacters: Record<string, boolean> = {}) {
    if (charaId && mutedCharacters[charaId]) return;
    this.stopVoice();

    if (asset.startsWith('mock://')) {
      const base = asset.includes('yui') ? 587.33 : 440;
      this.playTone(base, 0.12, this.voiceVol, 'triangle');
      setTimeout(() => this.playTone(base * 1.12, 0.14, this.voiceVol, 'triangle'), 110);
      return;
    }

    const audio = new Audio(assetUrl(asset));
    audio.volume = this.voiceVol;
    audio.play().catch(() => {});
    this.voiceEl = audio;
  }

  stopVoice() {
    if (this.voiceEl) {
      this.voiceEl.pause();
      this.voiceEl.currentTime = 0;
      this.voiceEl = null;
    }
  }
}

export const audioManager = new AudioManager();
