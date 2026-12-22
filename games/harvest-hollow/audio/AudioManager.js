/**
 * AudioManager.js — Milestone 6's Web Audio half (Gate-1 consult Q2, thread a5402760): the shell-side
 * graph that RENDERS the rules `js/audio/cueRules.js` owns. The split is the same one the lighting
 * layer keeps — the headless module decides WHAT may play (the cricket window, the 8-tile silence,
 * the once-a-day bell edge), this module decides HOW it sounds and never re-decides a rule.
 *
 * The manager is Node-safe by contract: it touches `globalThis` only inside `unlock()`, and the
 * backend is injectable — the tests pass a recording fake that stands in for the real AudioContext,
 * so the whole dispatch surface (every cue, the sustained cricket loop, the mute ramps) is exercised
 * headless. Outside a browser with no injected backend, `unlock()` flips `silent` and every call
 * no-ops instead of throwing — a headless harness must never crash on audio.
 *
 * The unlock path (Q2/Q7):
 *   - The shell calls `unlock()` from the title card's keydown AND pointerdown handlers (both are
 *     user gestures; iOS Safari only lets a context start inside one).
 *   - As an iOS/capturing fallback, the manager ALSO installs capture-phase `keydown`/`pointerdown`
 *     listeners on `window` the moment it is constructed — capture runs before any game listener,
 *     so a swallowed event still reaches us. They detach themselves after the first unlock.
 *
 * Mute is SESSION-ONLY (Q3): `setMuted` ramps the master gain, never touches the serializer.
 */

import {
  AUDIO_CUES, CURFEW_BELL_TOLLS, MUSIC_MELODIES, MUSIC_STEP_SECONDS,
} from '../../../js/audio/cueRules.js';

// ---------------------------------------------------------------------------
// Tuning — the manager's own sound design; the RULES live in cueRules.js
// ---------------------------------------------------------------------------

/** Master bus level: every cue is synthesized well below this, so nothing clips. */
const MASTER_LEVEL = 0.5;
/** The mute/unmute ramp length in seconds — a short smooth fade, never a click. */
const MUTE_RAMP_SECONDS = 0.08;
/** The cricket loop's ceiling gain — crickets are atmosphere, not a feature. */
const CRICKET_LEVEL = 0.045;
/** The cricket target-gain ramp (seconds). CueRules' docs ask the shell to add its own short
 *  ramp on top so a spawned Hollowed does not snap the loop. */
const CRICKET_RAMP_SECONDS = 0.35;
/** Spacing between the three curfew tolls, in seconds — slow, heavy, bronze. */
const BELL_TOLL_SPACING = 1.15;
// Q-174: adaptive soundtrack levels and ramps (conservative headroom under the master bus).
const MUSIC_MOOD_LEVEL = 0.55;
const MUSIC_THREAT_LEVEL = 0.7;
const MUSIC_CROSSFADE_SECONDS = 1.1;
const MUSIC_RAMP_SECONDS = 0.35;
const MUSIC_NOTE_PEAK = 0.1;

/** The cue names that take no arguments and are one-shot synths. */
const ONE_SHOT_CUES = new Set(AUDIO_CUES);

/**
 * Resolve the browser's AudioContext constructor (the webkit-prefixed one first-class, because
 * iOS Safari only exposes it there and only starts inside a gesture). Null outside a browser.
 * @returns {(new () => object)|null}
 */
function audioContextConstructor() {
  const g = typeof globalThis !== 'undefined' ? globalThis : {};
  if (typeof g.webkitAudioContext === 'function') return g.webkitAudioContext;
  if (typeof g.AudioContext === 'function') return g.AudioContext;
  return null;
}

/**
 * Build one short-lived tone: an oscillator through its own gain envelope (5 ms attack, exponential
 * decay), detached from the graph when it ends. The workhorse for every pitched cue.
 * @param {object} ctx the backend context
 * @param {object} master the master gain node every voice connects to
 * @param {object} spec
 * @param {number} spec.t0 the start time (context seconds)
 * @param {number} spec.freq the start frequency (Hz)
 * @param {string} [spec.type='sine'] the oscillator type
 * @param {number} spec.dur the total audible length (seconds)
 * @param {number} spec.peak the envelope peak (post-master)
 * @param {number} [spec.glideTo] where `freq` glides to by `t0 + dur`
 * @param {number} [spec.partial] an optional detuned overtone at `freq * partial` at half gain
 */
/** Q-193: connect a voice node to its bus, through a StereoPanner when a pan offset is given. */
function connectOut(ctx, node, dest, pan) {
  if (Number.isFinite(pan) && pan !== 0 && typeof ctx.createStereoPanner === 'function') {
    try {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(dest);
      return;
    } catch {
      // fall through to the centred connection
    }
  }
  node.connect(dest);
}

function tone(ctx, master, { t0, freq, type = 'sine', dur, peak, glideTo, partial, pan = 0 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (glideTo != null) osc.frequency.linearRampToValueAtTime(glideTo, t0 + dur);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(peak, t0 + 0.005);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(env);
  connectOut(ctx, env, master, pan);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);

  if (partial != null) {
    const over = ctx.createOscillator();
    over.type = type;
    over.frequency.setValueAtTime(freq * partial, t0);
    const overEnv = ctx.createGain();
    overEnv.gain.setValueAtTime(0.0001, t0);
    overEnv.gain.linearRampToValueAtTime(peak * 0.4, t0 + 0.005);
    overEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    over.connect(overEnv);
    connectOut(ctx, overEnv, master, pan);
    over.start(t0);
    over.stop(t0 + dur + 0.02);
  }
}

/**
 * Build one filtered-noise voice: the shared noise buffer through a biquad into a decaying envelope.
 * The workhorse for the hiss/whoosh/clink family.
 * @param {object} ctx the backend context
 * @param {object} master the master gain node
 * @param {object} noise the shared looping-free noise buffer (from {@link makeNoiseBuffer})
 * @param {object} spec
 * @param {number} spec.t0 the start time
 * @param {number} spec.dur the audible length
 * @param {number} spec.peak the envelope peak
 * @param {string} [spec.filter='lowpass'] the biquad type
 * @param {number} spec.filterFreq the biquad cutoff (Hz)
 * @param {number} [spec.filterEnd] where `filterFreq` sweeps to by `t0 + dur`
 * @param {number} [spec.Q=1] the biquad Q
 */
function noiseVoice(ctx, master, noise, { t0, dur, peak, filter = 'lowpass', filterFreq, filterEnd, Q = 1, pan = 0 }) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const bq = ctx.createBiquadFilter();
  bq.type = filter;
  bq.frequency.setValueAtTime(filterFreq, t0);
  if (filterEnd != null) bq.frequency.linearRampToValueAtTime(filterEnd, t0 + dur);
  bq.Q.setValueAtTime(Q, t0);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.03, dur * 0.3));
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(bq);
  bq.connect(env);
  connectOut(ctx, env, master, pan);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

/**
 * Q-177: a short procedural bird chirp — two to four quick high sine/triangle glides with a tiny
 * high-pass breath tick, scheduled into the day bus during the track's silent breaks. Three
 * deterministic patterns cycle so the occasional chirp never sounds like a looped sample.
 */
function birdChirp(ctx, bus, noise, t0, variant) {
  const patterns = [
    [[3000, 3650, 0.06, 0], [3450, 3950, 0.05, 0.09], [3100, 3500, 0.05, 0.17]],
    [[3600, 3100, 0.07, 0], [3300, 3750, 0.05, 0.12]],
    [[2800, 3350, 0.05, 0], [3150, 3800, 0.06, 0.08], [3500, 4050, 0.05, 0.17], [3200, 3600, 0.05, 0.25]],
  ];
  const notes = patterns[variant % patterns.length];
  for (const [freq, glideTo, dur, offset] of notes) {
    tone(ctx, bus, { t0: t0 + offset, freq, type: 'sine', dur, peak: 0.085, glideTo, partial: 1.5 });
    noiseVoice(ctx, bus, noise, {
      t0: t0 + offset, dur: dur * 0.7, peak: 0.028, filter: 'highpass', filterFreq: 4200,
    });
  }
}

/**
 * One second of mono white noise, shared by every noise voice (created once per context).
 * @param {object} ctx
 * @returns {object} the AudioBuffer
 */
function makeNoiseBuffer(ctx) {
  const buf = ctx.createBuffer(1, ctx.sampleRate ?? 44100, ctx.sampleRate ?? 44100);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

// ---------------------------------------------------------------------------
// The manager
// ---------------------------------------------------------------------------

/**
 * Create the shell's audio manager. Nothing is created until `unlock()` — construction is cheap and
 * side-effect-free outside the optional capture listeners (browser only).
 *
 * @param {object} [options]
 * @param {object|null} [options.backend=null] an injected AudioContext stand-in (the Node tests'
 *   recording fake). Null means "use the real `AudioContext` at unlock, or go silent".
 * @param {(cue: string) => void} [options.onUnknownCue=null] called for a `cue()` name outside
 *   `AUDIO_CUES` — a shell bug the manager reports, never a crash (cueRules' contract).
 * @returns {object} the manager
 */
export function createAudioManager({ backend = null, onUnknownCue = null } = {}) {
  /** @type {object|null} the backend context (real or injected); null until unlock in silent mode */
  let ctx = null;
  /** @type {object|null} the master gain node — every voice and the cricket loop hangs off it */
  let master = null;
  /** @type {object|null} the shared noise buffer for the hiss/whoosh family */
  let noise = null;
  /** @type {object|null} the sustained cricket loop: { source, target } once first activated */
  let crickets = null;
  /** @type {object|null} Q-193 ambience graph (wind/fog/diner/beacon beds; lazily built by setAmbience). */
  let ambience = null;
  /** @type {object|null} Q-174 adaptive soundtrack graph (built lazily by setMusic). */
  let music = null;

  const manager = {
    /** True once `unlock()` has run — even in silent mode (the gesture was honored). */
    unlocked: false,
    /** True when no backend and no AudioContext exist: every cue no-ops. */
    silent: false,
    /** The session-only mute flag (Q3): the serializer never sees it. */
    muted: false,
    /** Milestone 7: the player's master volume, 0..1. Like mute, it is a settings value, not save data. */
    volume: 1,

    /** The gain the master node should carry right now (mute wins over volume). */
    _masterGain() {
      return manager.muted ? 0.0001 : MASTER_LEVEL * manager.volume;
    },

    /**
     * Honor a first gesture: build the graph (real AudioContext or the injected backend), resume a
     * suspended context, and detach the capture fallback listeners. Safe to call any number of
     * times — later calls are no-ops. In silent mode (no backend, no AudioContext) this only flips
     * the flags; the shell's calls stay harmless.
     */
    unlock() {
      if (manager.unlocked) return;
      manager.unlocked = true;

      const Ctor = audioContextConstructor();
      const made = backend ?? (Ctor ? new Ctor() : null);
      if (!made) {
        manager.silent = true;
        return;
      }
      ctx = made;
      master = ctx.createGain();
      master.gain.value = manager._masterGain();
      master.connect(ctx.destination);
      noise = makeNoiseBuffer(ctx);
      manager.resume();
    },

    /**
     * Q-179: resume a context the OS parked when the tab went to the background, the screen locked
     * or the app was switched. Mobile browsers move the context to `suspended` (and iOS Safari to
     * `interrupted`); callers re-try on every gesture, focus and visibility return. Safe any number
     * of times; answers true only when a resume was actually requested. The returned promise (some
     * engines reject when called outside a gesture) is swallowed so a failed resume is never an
     * unhandled rejection.
     * @returns {boolean}
     */
    resume() {
      if (!ctx || typeof ctx.resume !== 'function') return false;
      if (ctx.state !== 'suspended' && ctx.state !== 'interrupted') return false;
      try {
        const pending = ctx.resume();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
        return true;
      } catch {
        return false;
      }
    },

    /**
     * Session-only mute (Q3): ramp the master gain down/up, never a hard cut — a click on a toll
     * is worse than the toll. The flag is remembered even before unlock so a mute pressed on the
     * title card applies the instant the graph appears.
     * @param {boolean} muted
     */
    setMuted(muted) {
      manager.muted = muted === true;
      manager._applyMasterGain();
    },

    /**
     * Milestone 7: the master volume, 0..1 (settings, not save data). Ramped like mute so a slider
     * never clicks; mute still wins — unmuting restores this level.
     * @param {number} volume
     */
    setVolume(volume) {
      const v = Number(volume);
      manager.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
      manager._applyMasterGain();
    },

    /** Ramp the live master node to the effective gain (no-op before unlock). */
    _applyMasterGain() {
      if (!ctx || !master) return;
      const t = ctx.currentTime;
      const g = master.gain;
      g.cancelScheduledValues?.(t);
      g.setValueAtTime(g.value ?? MASTER_LEVEL, t);
      g.linearRampToValueAtTime(manager._masterGain(), t + MUTE_RAMP_SECONDS);
    },

    /**
     * Q-174: build the adaptive soundtrack graph lazily on the first setMusic after unlock. Four
     * buses through the master: day, night, mine and threat. Each mood bus carries a pentatonic
     * pad / drone (oscillators + slow LFO gain wobble) tuned for the mood; the threat bus carries
     * a cold dissonant whine and sub throb that rise as a monster gets close. No audio assets.
     */
    _ensureMusic() {
      if (music) return music;
      if (!ctx || !master) return null;
      const mkBus = () => {
        const g = ctx.createGain();
        g.gain.value = 0.0001;
        g.connect(master);
        return g;
      };
      const day = mkBus();
      const night = mkBus();
      const mine = mkBus();
      const threat = mkBus();
      const sources = [];
      const pad = (bus, freq, type, peak, lfoRate) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        const env = ctx.createGain();
        env.gain.value = peak;
        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = lfoRate;
        const depth = ctx.createGain();
        depth.gain.value = peak * 0.35;
        lfo.connect(depth);
        depth.connect(env.gain);
        osc.connect(env);
        env.connect(bus);
        osc.start();
        lfo.start();
        sources.push(osc, lfo);
      };
      // Q-177: the day bus deliberately has NO sustained pad/drone — it plays a short phrase
      // (melody + soft bass notes scheduled by tickMusic) and then real silence / bird chirps.
      // night: cold minor/diminished drone; mine: hollow low cave drone.
      pad(night, 55.0, 'sine', 0.07, 0.05);
      pad(night, 82.41, 'sine', 0.045, 0.06);
      pad(night, 110.0, 'triangle', 0.035, 0.08);
      pad(night, 130.81, 'sine', 0.018, 0.04);
      pad(night, 155.56, 'sine', 0.012, 0.09);
      pad(mine, 43.65, 'sine', 0.075, 0.04);
      pad(mine, 65.41, 'triangle', 0.04, 0.06);
      pad(mine, 87.31, 'sine', 0.022, 0.05);
      pad(mine, 98.0, 'sine', 0.012, 0.07);
      // threat: dissonant high whine + sub throb.
      pad(threat, 466.16, 'sawtooth', 0.014, 0.8);
      pad(threat, 493.88, 'sawtooth', 0.014, 0.9);
      pad(threat, 73.42, 'sine', 0.055, 1.6);
      music = {
        buses: { day, night, mine, threat },
        sources,
        mood: null,
        threat: -1,
        duck: -1,
        birds: false,
        dusk: false,
        stepClock: 0,
        step: 0,
        primed: false,
      };
      return music;
    },

    /**
     * Q-174: steer the adaptive soundtrack. Called every tick by the shell with the pure
     * `soundtrackAt(...)` answer; unchanged (quantized) targets are ignored so a slowly moving
     * monster does not schedule a ramp on every frame. Mood changes crossfade the four buses;
     * the active mood bus scales by `moodDuck`; the threat bus rises with `threat`.
     * @param {{ mood?: 'day'|'night'|'mine', threat?: number, moodDuck?: number }} state
     */
    setMusic(state = {}) {
      if (manager.silent || !ctx || !master) return;
      const m = manager._ensureMusic();
      if (!m) return;
      const mood = state.mood === 'night' || state.mood === 'mine' ? state.mood : 'day';
      const threatRaw = Number.isFinite(state.threat) ? Math.max(0, Math.min(1, state.threat)) : 0;
      const duckRaw = Number.isFinite(state.moodDuck) ? Math.max(0, Math.min(1, state.moodDuck)) : 1;
      const birds = state.birds === true;
      // Q-193: dusk swaps the day phrase for the lower dusk variation (amber hour 16:00–19:30).
      const dusk = state.dusk === true;
      // Quantize so continuous movement only re-ramps at audible steps (Q-174 guardrail).
      const threat = Math.round(threatRaw * 20) / 20;
      const duck = Math.round(duckRaw * 50) / 50;
      if (m.primed && m.mood === mood && m.birds === birds && m.dusk === dusk &&
        Math.abs(m.threat - threat) < 0.001 && Math.abs(m.duck - duck) < 0.001) return;
      const t = ctx.currentTime;
      const moodChanged = !m.primed || m.mood !== mood;
      const prevMood = m.mood;
      const prevDuck = m.duck;
      m.mood = mood;
      m.threat = threat;
      m.duck = duck;
      m.birds = birds;
      m.dusk = dusk;
      if (moodChanged) {
        for (const name of ['day', 'night', 'mine']) {
          const bus = m.buses[name].gain;
          const target = name === mood ? Math.max(0.0001, MUSIC_MOOD_LEVEL * duck) : 0.0001;
          bus.cancelScheduledValues?.(t);
          bus.setValueAtTime(bus.value ?? 0.0001, t);
          bus.linearRampToValueAtTime(target, t + MUSIC_CROSSFADE_SECONDS);
        }
        if (prevMood != null && prevMood !== mood) m.step = 0;
      } else if (prevDuck !== duck) {
        const bus = m.buses[mood].gain;
        const target = Math.max(0.0001, MUSIC_MOOD_LEVEL * duck);
        bus.cancelScheduledValues?.(t);
        bus.setValueAtTime(bus.value ?? 0.0001, t);
        bus.linearRampToValueAtTime(target, t + MUSIC_RAMP_SECONDS);
      }
      m.primed = true;
      const tbus = m.buses.threat.gain;
      const tTarget = Math.max(0.0001, MUSIC_THREAT_LEVEL * threat);
      tbus.cancelScheduledValues?.(t);
      tbus.setValueAtTime(tbus.value ?? 0.0001, t);
      tbus.linearRampToValueAtTime(tTarget, t + MUSIC_RAMP_SECONDS);
    },

    /**
     * Q-174: advance the tiny deterministic step sequencer for the active mood. Called each tick
     * with the engine dt; dt is clamped so a tab-switch gap can advance at most one step, never a
     * burst of simultaneous notes. Plays one sparse melody note per 0.42 s step into the active
     * mood bus and a low double-thump heartbeat into the threat bus when a monster is near.
     * @param {number} dt seconds since the last tick
     */
    tickMusic(dt) {
      if (manager.silent || !ctx || !master) return;
      const m = music;
      if (!m || !m.primed) return;
      const delta = Number.isFinite(dt) && dt > 0 ? Math.min(dt, MUSIC_STEP_SECONDS) : 0;
      if (!(delta > 0)) return;
      m.stepClock += delta;
      if (m.stepClock + 1e-9 < MUSIC_STEP_SECONDS) return;
      m.stepClock = Math.max(0, m.stepClock - MUSIC_STEP_SECONDS);
      const step = m.step++;
      const dayDusk = m.mood === 'day' && m.dusk === true;
      const pattern = dayDusk
        ? MUSIC_MELODIES.dusk
        : (MUSIC_MELODIES[m.mood] ?? MUSIC_MELODIES.day);
      const slot = step % pattern.length;
      const freq = pattern[slot];
      const t0 = ctx.currentTime + 0.01;
      if (freq != null) {
        tone(ctx, m.buses[m.mood], {
          t0,
          freq,
          type: m.mood === 'day' ? (dayDusk ? 'sine' : 'triangle') : 'sine',
          dur: m.mood === 'mine' ? 1.4 : (dayDusk ? 1.0 : 0.8),
          peak: MUSIC_NOTE_PEAK * (m.mood === 'day' ? (dayDusk ? 0.85 : 1) : 0.9),
        });
      }
      if (m.mood === 'day') {
        // Q-177: soft short bass notes under the phrase (no continuous pad); the back half of the
        // 32-step day loop is real silence, filled only by occasional bird chirps when outdoors
        // and nothing dangerous is near.
        if (slot === 0) tone(ctx, m.buses.day, { t0, freq: dayDusk ? 98.0 : 130.81, type: 'sine', dur: 1.2, peak: dayDusk ? 0.05 : 0.055 });
        if (slot === 6) tone(ctx, m.buses.day, { t0, freq: dayDusk ? 146.83 : 196.0, type: 'sine', dur: 1.0, peak: dayDusk ? 0.038 : 0.042 });
        const chirpAt = slot === 14 ? 0 : slot === 19 ? 1 : slot === 24 ? 2 : slot === 28 ? 1 : -1;
        if (m.birds && m.threat < 0.35 && chirpAt >= 0) {
          birdChirp(ctx, m.buses.day, noise, t0, chirpAt + Math.floor(step / pattern.length));
        }
      }
      if (m.threat > 0.05 && step % 2 === 0) {
        const peak = 0.16 * m.threat;
        tone(ctx, m.buses.threat, { t0, freq: 64, type: 'sine', dur: 0.18, peak, glideTo: 42 });
        tone(ctx, m.buses.threat, { t0: t0 + 0.17, freq: 56, type: 'sine', dur: 0.2, peak: peak * 0.75, glideTo: 38 });
      }
    },

    /**
     * Q-193: build the ambience bed graph lazily on the first setAmbience after unlock. Separate
     * from the music buses so the Q-174/Q-177 oscillator/gain counts stay untouched. Four beds:
     * wind (looping band-passed noise), fog (looping low-passed noise), diner (warm 60/110/220 Hz
     * hum), beacon (a chime-only bus ticked by tickAmbience).
     */
    _ensureAmbience() {
      if (ambience) return ambience;
      if (!ctx || !master) return null;
      const mkGain = () => {
        const g = ctx.createGain();
        g.gain.value = 0.0001;
        g.connect(master);
        return g;
      };
      const windGain = mkGain();
      const fogGain = mkGain();
      const dinerGain = mkGain();
      const beaconGain = mkGain();
      const sources = [];
      const noiseLoop = (dest, type, freq, Q) => {
        const src = ctx.createBufferSource();
        src.buffer = noise;
        src.loop = true;
        const bq = ctx.createBiquadFilter();
        bq.type = type;
        bq.frequency.value = freq;
        if (bq.Q != null) bq.Q.value = Q;
        src.connect(bq);
        bq.connect(dest);
        src.start();
        sources.push(src);
      };
      noiseLoop(windGain, 'bandpass', 520, 0.55);
      noiseLoop(fogGain, 'lowpass', 190, 0.7);
      const hum = (dest, freq, peak) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const env = ctx.createGain();
        env.gain.value = peak;
        osc.connect(env);
        env.connect(dest);
        osc.start();
        sources.push(osc);
      };
      hum(dinerGain, 60, 0.5);
      hum(dinerGain, 110, 0.28);
      hum(dinerGain, 220, 0.12);
      ambience = {
        buses: { wind: windGain, fog: fogGain, diner: dinerGain, beacon: beaconGain },
        sources,
        levels: { wind: -1, fog: -1, diner: -1, beacon: -1 },
        chimeClock: 0,
        chimeStep: 0,
        primed: false,
      };
      return ambience;
    },

    /**
     * Q-193: steer the ambience beds (0..1 each, quantized to 0.05 so continuous motion does not
     * re-ramp every frame). Called by the shell from the pure `ambienceAt(...)` answer.
     * @param {{ wind?: number, fog?: number, diner?: number, beacon?: number }} state
     */
    setAmbience(state = {}) {
      if (manager.silent || !ctx || !master) return;
      const a = manager._ensureAmbience();
      if (!a) return;
      const q = (v) => Math.round(Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0)) * 20) / 20;
      const wind = q(state.wind);
      const fog = q(state.fog);
      const diner = q(state.diner);
      const beacon = q(state.beacon);
      if (a.primed && a.levels.wind === wind && a.levels.fog === fog
        && a.levels.diner === diner && a.levels.beacon === beacon) return;
      const t = ctx.currentTime;
      const ramp = (name, level, scale) => {
        const g = a.buses[name].gain;
        g.cancelScheduledValues?.(t);
        g.setValueAtTime(g.value ?? 0.0001, t);
        g.linearRampToValueAtTime(Math.max(0.0001, level * scale), t + 0.35);
        a.levels[name] = level;
      };
      ramp('wind', wind, 0.115);
      ramp('fog', fog, 0.09);
      ramp('diner', diner, 0.065);
      ramp('beacon', beacon, 0.16);
      a.primed = true;
    },

    /**
     * Q-193: advance the Beacon music-box timer — a soft high chime every ~1.7 s while the farmer
     * is near lit Beacon light (the pure beaconChimeLevel controls the gain).
     * @param {number} dt seconds
     */
    tickAmbience(dt) {
      if (manager.silent || !ctx || !master) return;
      const a = ambience;
      if (!a || !a.primed || !(a.levels.beacon > 0.05)) return;
      const delta = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.5) : 0;
      if (!(delta > 0)) return;
      a.chimeClock += delta;
      if (a.chimeClock < 1.7) return;
      a.chimeClock = 0;
      const notes = [659.25, 783.99, 987.77, 880.0, 1046.5];
      const freq = notes[a.chimeStep++ % notes.length];
      // M15 review fix: the beacon bus gain already carries the 0.16 * level scale — keep the
      // voice peak constant so outdoor chimes (~level 0.2) are not double-attenuated to silence.
      tone(ctx, a.buses.beacon, {
        t0: ctx.currentTime + 0.01, freq, type: 'sine', dur: 1.25, peak: 0.16, partial: 2.0,
      });
    },

    /**
     * Dispatch one one-shot cue by name. Unknown names never throw (cueRules' contract): the
     * `onUnknownCue` hook gets the shell bug, the graph stays untouched. The curfew bell schedules
     * {@link CURFEW_BELL_TOLLS} slow tolls from `CURFEW_BELL_TOLLS`'s count — the manager owns the
     * spacing, the rules own the count.
     * @param {string} name a name from `AUDIO_CUES`
     */
    cue(name, options = {}) {
      if (!ONE_SHOT_CUES.has(name)) {
        if (onUnknownCue) onUnknownCue(name);
        return;
      }
      if (manager.silent || !ctx || !master) return;
      const volume = Number.isFinite(options?.volume) ? Math.max(0, Math.min(1.5, options.volume)) : 1;
      // Q-193: optional stereo pan (-1 left .. +1 right) for directional cues (Wailer scream).
      const pan = Number.isFinite(options?.pan) ? Math.max(-1, Math.min(1, options.pan)) : 0;
      const t0 = ctx.currentTime + 0.005;
      switch (name) {
        // 6:00 PM: three slow bronze tolls — a low fundamental with a bronze partial, long decay.
        case 'curfewBell': {
          for (let i = 0; i < CURFEW_BELL_TOLLS; i++) {
            tone(ctx, master, { t0: t0 + i * BELL_TOLL_SPACING, freq: 196, type: 'sine', dur: 2.4, peak: 0.55, partial: 2.76 });
          }
          return;
        }
        // A snuffed or burned-out torch: a muffled hiss over a low settling thud.
        case 'torchSnuff':
        case 'torchBurnout': {
          noiseVoice(ctx, master, noise, { t0, dur: 0.3, peak: 0.22, filter: 'lowpass', filterFreq: 1100 });
          tone(ctx, master, { t0: t0 + 0.02, freq: 95, type: 'sine', dur: 0.35, peak: 0.3, glideTo: 52 });
          return;
        }
        // Hoe on soil: a dull thud with a scrape of dirt.
        case 'till': {
          tone(ctx, master, { t0, freq: 120, type: 'sine', dur: 0.14, peak: 0.3, glideTo: 70 });
          noiseVoice(ctx, master, noise, { t0, dur: 0.12, peak: 0.12, filter: 'lowpass', filterFreq: 500 });
          return;
        }
        // Axe on wood: a mid knock with a chip of noise.
        case 'chop': {
          tone(ctx, master, { t0, freq: 210, type: 'triangle', dur: 0.11, peak: 0.32, glideTo: 130 });
          noiseVoice(ctx, master, noise, { t0, dur: 0.05, peak: 0.1, filter: 'highpass', filterFreq: 1800 });
          return;
        }
        // Pickaxe on stone/ore: a bright metallic ping.
        case 'clink': {
          tone(ctx, master, { t0, freq: 1900, type: 'sine', dur: 0.13, peak: 0.18, partial: 1.42 });
          noiseVoice(ctx, master, noise, { t0, dur: 0.04, peak: 0.06, filter: 'highpass', filterFreq: 3200 });
          return;
        }
        // Sword swing: a short upward noise sweep.
        case 'slash': {
          noiseVoice(ctx, master, noise, { t0, dur: 0.18, peak: 0.16, filter: 'bandpass', filterFreq: 700, filterEnd: 3000, Q: 2 });
          return;
        }
        // Pickup: a small bright rising blip.
        case 'pickup': {
          tone(ctx, master, { t0, freq: 520, type: 'sine', dur: 0.09, peak: 0.2, glideTo: 780 });
          return;
        }
        // A door/building entry: a slow creaking glide down.
        case 'doorCreak': {
          tone(ctx, master, { t0, freq: 260, type: 'sawtooth', dur: 0.5, peak: 0.08, glideTo: 140 });
          return;
        }
        // The Highway Loop Warp's soft wind swell.
        case 'warpWhoosh': {
          noiseVoice(ctx, master, noise, { t0, dur: 0.6, peak: 0.18, filter: 'bandpass', filterFreq: 380, filterEnd: 900, Q: 1.4 });
          return;
        }
        // Q-172/Q-193: The Wailer's distant night scream — directional pan (left/right of the
        // farmer), rising moan cracking into a sawtooth shriek.
        case 'wailerScream': {
          tone(ctx, master, { t0, freq: 96, type: 'sawtooth', dur: 0.9, peak: 0.08 * volume, glideTo: 150, pan });
          tone(ctx, master, { t0: t0 + 0.35, freq: 190, type: 'sawtooth', dur: 1.15, peak: 0.15 * volume, glideTo: 720, partial: 1.5, pan });
          tone(ctx, master, { t0: t0 + 1.0, freq: 640, type: 'sawtooth', dur: 0.8, peak: 0.1 * volume, glideTo: 260, pan });
          noiseVoice(ctx, master, noise, { t0: t0 + 0.2, dur: 1.5, peak: 0.09 * volume, filter: 'bandpass', filterFreq: 520, filterEnd: 2300, Q: 2.5, pan });
          return;
        }
        // Q-172: the 1.3 s wail wind-up — two inharmonic saws climbing with rising air noise.
        case 'wailerWindup': {
          tone(ctx, master, { t0, freq: 220, type: 'sawtooth', dur: 1.25, peak: 0.2 * volume, glideTo: 980, pan });
          tone(ctx, master, { t0, freq: 331, type: 'sawtooth', dur: 1.25, peak: 0.12 * volume, glideTo: 1460, pan });
          noiseVoice(ctx, master, noise, { t0, dur: 1.2, peak: 0.12 * volume, filter: 'bandpass', filterFreq: 700, filterEnd: 3000, Q: 4, pan });
          return;
        }
        // Q-172: the scream burst — harsh descending screech, a square shard and a sub drop.
        case 'wailerBurst': {
          tone(ctx, master, { t0, freq: 1100, type: 'sawtooth', dur: 0.55, peak: 0.26 * volume, glideTo: 170, partial: 1.5, pan });
          tone(ctx, master, { t0, freq: 1090, type: 'square', dur: 0.5, peak: 0.09 * volume, glideTo: 180, pan });
          noiseVoice(ctx, master, noise, { t0, dur: 0.5, peak: 0.15 * volume, filter: 'highpass', filterFreq: 1400, filterEnd: 380, pan });
          tone(ctx, master, { t0: t0 + 0.05, freq: 90, type: 'sine', dur: 0.5, peak: 0.24 * volume, glideTo: 32, pan });
          return;
        }
        // Q-192: the Night-1 watcher's dry whisper — a short band-passed breath with a thin tone.
        case 'watcherWhisper': {
          noiseVoice(ctx, master, noise, { t0, dur: 0.85, peak: 0.085 * volume, filter: 'bandpass', filterFreq: 950, filterEnd: 320, Q: 5 });
          tone(ctx, master, { t0: t0 + 0.08, freq: 238, type: 'sine', dur: 0.5, peak: 0.03 * volume, glideTo: 188, partial: 2.02 });
          return;
        }
        // Q-192: Storm Night thunder — a low-passed rumble rolling off into sub.
        case 'thunder': {
          noiseVoice(ctx, master, noise, { t0, dur: 1.6, peak: 0.2 * volume, filter: 'lowpass', filterFreq: 420, filterEnd: 90 });
          tone(ctx, master, { t0: t0 + 0.06, freq: 64, type: 'sine', dur: 1.4, peak: 0.26 * volume, glideTo: 32 });
          return;
        }
        // Q-193: distant bell echo — three soft, spaced re-tolls after the bronze bell.
        case 'bellEcho': {
          const echoes = [[0.95, 0.15], [1.9, 0.09], [2.85, 0.055]];
          for (const [delay, peak] of echoes) {
            tone(ctx, master, { t0: t0 + delay, freq: 196, type: 'sine', dur: 2.4, peak: peak * volume, partial: 2.76 });
            noiseVoice(ctx, master, noise, { t0: t0 + delay, dur: 1.8, peak: 0.035 * volume, filter: 'lowpass', filterFreq: 420 });
          }
          return;
        }
        // Q-193: Beacon music-box chime — a bright four-note arpeggio with a bell-like partial.
        case 'beaconChime': {
          const notes = [[0, 523.25], [0.12, 659.25], [0.24, 783.99], [0.4, 1046.5]];
          for (const [offset, freq] of notes) {
            tone(ctx, master, { t0: t0 + offset, freq, type: 'sine', dur: 1.5, peak: 0.13 * volume, partial: 2.0 });
          }
          return;
        }
        // M19 (Q-197): the Storm porch knock — three slow, low knocks on the farmhouse door.
        case 'porchKnock': {
          const knocks = [[0, 0.26], [0.42, 0.22], [0.84, 0.26]];
          for (const [delay, peak] of knocks) {
            tone(ctx, master, { t0: t0 + delay, freq: 92, type: 'sine', dur: 0.16, peak: peak * volume, glideTo: 58 });
            noiseVoice(ctx, master, noise, { t0: t0 + delay, dur: 0.07, peak: 0.07 * volume, filter: 'lowpass', filterFreq: 380 });
          }
          return;
        }
        // Unreachable: ONE_SHOT_CUES guards the switch.
        default:
          return;
      }
    },

    /**
     * Steer the sustained dusk-cricket loop — the ONE cue that is state, not an event. The shell
     * computes {@link cricketAmbient}'s `{ active, gain }` every tick and calls this with it; the
     * manager ramps toward the target so the loop never snaps. The loop stays alive once started and
     * simply rides at gain 0 when a Hollowed closes to the silence radius (dead silence, Q6) — no
     * restart click, no timer to leak.
     * @param {{ active: boolean, gain: number }} state from `cricketAmbient`
     */
    setCricket(state) {
      if (manager.silent || !ctx || !master) return;
      const target = state.active === true ? Math.max(0, Math.min(1, state.gain ?? 0)) * CRICKET_LEVEL : 0;
      if (!crickets) {
        if (target <= 0) return; // nothing to steer yet — the first active tick builds the loop
        // Noise through a high-Q band around the cricket band, gated by two LFOs: a fast chirp
        // texture and a slow burst envelope.
        const src = ctx.createBufferSource();
        src.buffer = noise;
        src.loop = true;
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 4400;
        band.Q.value = 9;
        const gate = ctx.createGain();
        gate.gain.value = 0.5;
        const chirp = ctx.createOscillator();
        chirp.type = 'square';
        chirp.frequency.value = 27;
        const chirpDepth = ctx.createGain();
        chirpDepth.gain.value = 0.5;
        const burst = ctx.createOscillator();
        burst.type = 'square';
        burst.frequency.value = 2.6;
        const burstDepth = ctx.createGain();
        burstDepth.gain.value = 0.5;
        const targetGain = ctx.createGain();
        targetGain.gain.value = 0.0001;
        chirp.connect(chirpDepth);
        chirpDepth.connect(gate.gain);
        burst.connect(burstDepth);
        burstDepth.connect(gate.gain);
        src.connect(band);
        band.connect(gate);
        gate.connect(targetGain);
        targetGain.connect(master);
        src.start();
        chirp.start();
        burst.start();
        crickets = { source: src, target: targetGain };
      }
      const t = ctx.currentTime;
      const g = crickets.target.gain;
      g.cancelScheduledValues?.(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(Math.max(target, 0.0001), t + CRICKET_RAMP_SECONDS);
    },

    /** Tear down: remove the capture listeners, stop the loop, close the context (browser only). */
    dispose() {
      detachGestureListeners();
      if (crickets && ctx) {
        try {
          crickets.source.stop();
        } catch { /* an already-stopped source is fine */ }
        crickets = null;
      }
      if (music && ctx) {
        for (const source of music.sources) {
          try {
            source.stop();
          } catch { /* an already-stopped source is fine */ }
        }
        music = null;
      }
      if (ambience && ctx) {
        for (const source of ambience.sources) {
          try {
            source.stop();
          } catch { /* an already-stopped source is fine */ }
        }
        ambience = null;
      }
      if (ctx && typeof ctx.close === 'function') ctx.close();
      ctx = null;
      master = null;
      noise = null;
      manager.unlocked = false;
      manager.silent = false;
    },
  };

  // Q-179: one lifetime capture listener set serves BOTH the first-gesture unlock (Q2 — capture
  // runs before any game listener, so a swallowed event still reaches it) and the resume-after-
  // background hook: every key / pointer / touch unlocks the first time, then resumes a suspended
  // (or iOS `interrupted`) context. Window focus and document visibilitychange also try to resume
  // when the tab comes back (the promise rejection is swallowed inside `resume()`). Browser-only,
  // each DOM probe guarded separately so a Node test stub with only one global stays safe;
  // dispose() tears the whole set down.
  let gestureCleanup = null;
  function detachGestureListeners() {
    if (gestureCleanup) {
      gestureCleanup();
      gestureCleanup = null;
    }
  }
  {
    const win = typeof globalThis !== 'undefined' && globalThis.window
      && typeof globalThis.window.addEventListener === 'function' ? globalThis.window : null;
    const doc = typeof globalThis !== 'undefined' && globalThis.document
      && typeof globalThis.document.addEventListener === 'function' ? globalThis.document : null;
    const onGesture = () => {
      if (manager.unlocked) manager.resume();
      else manager.unlock();
    };
    const onVisible = () => {
      const d = typeof globalThis !== 'undefined' ? globalThis.document : null;
      if (d && d.hidden === true) return;
      manager.resume();
    };
    if (win) {
      win.addEventListener('keydown', onGesture, true);
      win.addEventListener('pointerdown', onGesture, true);
      win.addEventListener('touchstart', onGesture, { capture: true, passive: true });
      win.addEventListener('focus', onVisible);
    }
    if (doc) doc.addEventListener('visibilitychange', onVisible);
    gestureCleanup = () => {
      if (win) {
        win.removeEventListener('keydown', onGesture, true);
        win.removeEventListener('pointerdown', onGesture, true);
        win.removeEventListener('touchstart', onGesture, true);
        win.removeEventListener('focus', onVisible);
      }
      if (doc) doc.removeEventListener('visibilitychange', onVisible);
    };
  }

  return manager;
}