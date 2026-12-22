/**
 * valleyRhythm.js — M17 (Q-195): the pure rules behind the "one more day" loop — the Dusk Forecast
 * (what tonight will be, shown on the HUD from the morning on and toasted at the 5:30 eve bell /
 * nightfall) and the Morning Report (the dawn tally of what the night cost and what held).
 *
 * Everything here is derived from existing state — the M13/M16 signature-night calendar
 * (`signatureNightAt`, now cycle-aware) and the shell's runtime night counters / `farmSummary` —
 * so there is no save-format change (the counters are runtime-only, reset at dawn).
 *
 * Pure and headless: no DOM, no engine, no session, no clock reads.
 *
 * @module progression/valleyRhythm
 */
import { signatureNightAt } from '../monsters/signatureNights.js';
import { echoFogWaveBonus, echoWailerCount, normalizeEchoCycle } from './valleyRemembers.js';
// M20 (Q-198): The Valley's Week — the Sunday-night Hollow Tide layers on the signature identity.
import { HOLLOW_TIDE_LINES, hollowTidePlanAt } from './valleysWeek.js';

/** Human labels for every signature-night id the forecast / report can name. */
export const NIGHT_LABELS = Object.freeze({
  watcher: 'The First Night',
  onboarding: 'First Night',
  firstCry: 'The First Cry',
  storm: 'Storm Night',
  fogWall: 'Fog-Wall Night',
  quiet: 'Quiet Night',
  lifted: 'The Fog Lifts',
});

/** Forecast tone -> HUD/card colour. */
export const FORECAST_COLORS = Object.freeze({
  calm: '#9fb4a6',
  eerie: '#d3b37a',
  warning: '#f0a24a',
  danger: '#ff8a6b',
});

/**
 * Tonight's forecast, derived from the same signature-night rules that drive the actual night.
 *
 * @param {object} [state]
 * @param {number} [state.daysPlayed=1]
 * @param {boolean} [state.day1IntroDone=false]
 * @param {{ homestead: boolean, woods: boolean, mine: boolean }|null} [state.beacons=null]
 * @param {number} [state.cycle=0] the M16 echo cycle
 * M20 (Q-198): Sunday nights add the **Hollow Tide** (`hollowTide: true`, `tide: {...}`), appended
 * to `hud` / `eve` / `nightfall` / `hint`; a calm night escalated by the tide takes the `warning`
 * tone. Non-Sunday nights answer `hollowTide: false`, `tide: null` and the exact pre-M20 strings.
 *
 * @returns {{
 *   id: string, label: string, tone: 'calm'|'eerie'|'warning'|'danger', color: string,
 *   hud: string, eve: string, nightfall: string, hint: string,
 *   waveBonus: number, wailers: number, cycle: number,
 *   hollowTide: boolean, tide: object|null
 * }}
 */
export function duskForecastAt({ daysPlayed = 1, day1IntroDone = false, beacons = null, cycle = 0 } = {}) {
  const sig = signatureNightAt({ daysPlayed, day1IntroDone, beacons, cycle });
  const c = normalizeEchoCycle(cycle);
  const waveBonus = echoFogWaveBonus(c);
  const wailers = echoWailerCount(c);
  // M20 (Q-198): Sunday nights carry the Hollow Tide — a modifier layered OVER the signature
  // identity (a Storm/Fog-Wall Sunday keeps its id, label and tone and appends the tide wording).
  const tide = hollowTidePlanAt({ daysPlayed, day1IntroDone, beacons, cycle: c });
  const base = { id: sig.id, label: NIGHT_LABELS[sig.id] ?? 'Night', waveBonus, wailers, cycle: c };
  const result = forecastForSignature(sig.id, base, c, waveBonus, wailers, daysPlayed);
  if (tide.active !== true) return { ...result, hollowTide: false, tide: null };
  // A calm night that turns into a Hollow Tide reads as a warning, not a calm night.
  const tone = result.tone === 'calm' ? 'warning' : result.tone;
  const color = tone === result.tone ? result.color : FORECAST_COLORS.warning;
  return {
    ...result,
    tone,
    color,
    hollowTide: true,
    tide: Object.freeze({
      label: HOLLOW_TIDE_LINES.label,
      hud: HOLLOW_TIDE_LINES.hud,
      eve: HOLLOW_TIDE_LINES.eve,
      nightfall: HOLLOW_TIDE_LINES.nightfall,
      hint: HOLLOW_TIDE_LINES.hint,
      waveCrawlers: tide.waveCrawlers,
      hollowed: tide.hollowed,
      fogDensityScale: tide.fogDensityScale,
    }),
    hud: `${result.hud} ${HOLLOW_TIDE_LINES.hud}`,
    eve: `${result.eve} ${HOLLOW_TIDE_LINES.eve}`,
    nightfall: `${result.nightfall} ${HOLLOW_TIDE_LINES.nightfall}`,
    hint: `${result.hint} ${HOLLOW_TIDE_LINES.hint}`,
  };
}

/**
 * The base forecast for one signature-night id (the pre-M20 per-night wording). Split out of
 * {@link duskForecastAt} so the Hollow Tide modifier can wrap every night uniformly.
 * @returns {{ id: string, label: string, tone: string, color: string, hud: string, eve: string, nightfall: string, hint: string, waveBonus: number, wailers: number, cycle: number }}
 */
function forecastForSignature(sigId, base, c, waveBonus, wailers, daysPlayed) {
  switch (sigId) {
    case 'lifted':
      return {
        ...base, tone: 'calm', color: FORECAST_COLORS.calm,
        hud: 'Tonight — clear. The road is open and the valley sleeps.',
        eve: 'The 5:30 bell rings over an open road — no fog is gathering tonight.',
        nightfall: 'Nightfall — the road stays open, and the valley sleeps.',
        hint: 'The fog has lifted: a quiet night to build, farm and explore.',
      };
    case 'watcher':
      return {
        ...base, tone: 'eerie', color: FORECAST_COLORS.eerie,
        hud: 'Tonight — the first night. Stay close to a light.',
        eve: 'The 5:30 bell rings — the town is closing up. The first night comes with the dark: stay close to a light.',
        nightfall: 'Nightfall — the dark rolls in, and the fog with it.',
        hint: 'The first night is a watcher’s night: stay near the porch light.',
      };
    case 'firstCry':
      return {
        ...base, tone: 'eerie', color: FORECAST_COLORS.eerie,
        hud: 'Tonight — The First Cry. Something far off will cry out at dark.',
        eve: 'The 5:30 bell rings — the town closes up, and the wind carries something far off. Light your torches before dark.',
        nightfall: 'Nightfall — the dark rolls in, and the fog with it.',
        hint: 'A quiet warning night — until the first cry rings out at nightfall.',
      };
    case 'storm':
      return {
        ...base, tone: 'warning', color: FORECAST_COLORS.warning,
        hud: 'Tonight — Storm. Streetlamps sputter; keep Duskbells on steady light, and mind who knocks after 22:30.',
        eve: 'The 5:30 bell rings — wind is rising. A storm is coming with the dark; keep your own light close and your Duskbells under a steady lamp.',
        nightfall: 'Nightfall — a storm breaks over the valley. Rain lashes the lamps and streetlamps sputter.',
        hint: 'Storm Night: streetlamps and unlinked braziers sputter, a Duskbell can wither on a guttering lamp, and something may knock at your door after 22:30.',
      };
    case 'fogWall':
      return {
        ...base, tone: 'danger', color: FORECAST_COLORS.danger,
        hud: c > 0
          ? `Tonight — thicker Fog-Wall Night; ${waveBonus} extra field crawler${waveBonus === 1 ? '' : 's'}. Light the crops.`
          : 'Tonight — Fog-Wall Night. Crawlers hunt unlit crops; light them before dark.',
        eve: c > 0
          ? 'The 5:30 bell rings - the town closes up, and a thicker fog wall is gathering. Light your crops before dark.'
          : 'The 5:30 bell rings - the town closes up, and fog is gathering into a wall. Light your crops before dark.',
        nightfall: c > 0
          ? 'Nightfall — a thicker fog-wall night, remembered from your last run. More Blight-Crawlers crawl for the unlit field and hunt your lantern.'
          : 'Nightfall — a fog-wall night. Blight-Crawlers will crawl for unlit crops and hunt your lantern.',
        hint: `Fog-Wall Night${c > 0 ? ` (Echo Cycle ${c})` : ''}: thick banks swallow landmarks and Crawlers hunt your lantern. Light the field.`,
      };
    case 'quiet':
    default:
      return {
        ...base, tone: 'calm', color: FORECAST_COLORS.calm,
        hud: daysPlayed >= 2 && wailers > 0
          ? `Tonight — Quiet. ${wailers} Wailer${wailers === 1 ? '' : 's'} walk${wailers === 1 ? 's' : ''} after midnight.`
          : 'Tonight — Quiet. The dark is only the dark.',
        eve: 'The 5:30 bell - the town is closing up. Doors lock at six.',
        nightfall: 'Nightfall — the dark rolls in, and the fog with it.',
        hint: 'Quiet Night: no fog wall, no storm — just the midnight dark.',
      };
  }
}

/**
 * Fresh runtime night counters (never serialized — reset at dawn and on every fresh run / load).
 * @returns {{ blightedCrops: number, destroyedCrops: number, torchesSnuffed: number,
 *   monstersKilled: number, hitsTaken: number, wailerSeen: boolean, forecastId: string|null,
 *   hollowTide: boolean }}
 */
export function createNightStats() {
  return {
    blightedCrops: 0,
    destroyedCrops: 0,
    torchesSnuffed: 0,
    monstersKilled: 0,
    hitsTaken: 0,
    wailerSeen: false,
    forecastId: null,
    // M20 (Q-198): tonight's forecast carried the Sunday-night Hollow Tide (Morning Report notes it).
    hollowTide: false,
  };
}

/**
 * M17 (Q-195): pure guard for the delayed (320ms) Morning Report opening — the scheduled callback
 * only opens the card when its token is still current, the game is back on the live play screen,
 * the sleep fade finished and no warp/sleep fade is in flight (so the dawn thumbnail is a real
 * morning frame, never the black fade). The shell bumps `morningReportSeq` on every fresh run,
 * load, title return and New Game+.
 * @param {{ currentSeq?: number, seq?: number, screen?: string, sleeping?: boolean, fadeTarget?: number }} input
 * @returns {boolean}
 */
export function shouldOpenMorningReport({
  currentSeq, seq, screen = 'title', sleeping = false, fadeTarget = 1,
} = {}) {
  return currentSeq === seq && screen === 'playing' && sleeping !== true && fadeTarget === 0;
}

/**
 * Did a night happen that deserves a Morning Report? A night began (the forecast recorded at
 * nightfall), any night event landed, a Wailer walked, or the Cozy Fail fired. A daytime nap with
 * no night gets no card.
 * @param {object|null} nightStats
 * @param {boolean} [fromFail=false]
 * @returns {boolean}
 */
export function hasMorningReport(nightStats, fromFail = false) {
  if (fromFail === true) return true;
  const s = nightStats ?? {};
  if (typeof s.forecastId === 'string' && s.forecastId !== '') return true;
  return (Number(s.blightedCrops) || 0) + (Number(s.destroyedCrops) || 0)
    + (Number(s.torchesSnuffed) || 0) + (Number(s.monstersKilled) || 0)
    + (Number(s.hitsTaken) || 0) > 0
    || s.wailerSeen === true;
}

/**
 * The dawn tally — grades the night and lays out the rows/notes the Morning Report card shows.
 * Deterministic over its inputs; the shell attaches the Night Strip previews after.
 *
 * @param {object} input
 * @param {object|null} [input.nightStats]
 * @param {number} [input.day=1] the NEW day number (already rolled)
 * @param {{ grown?: number, ready?: number, dried?: number, sold?: number }|null} [input.farmSummary]
 * @param {boolean} [input.watcherVanished=false]
 * @param {boolean} [input.fromFail=false]
 * @returns {{
 *   day: number, nightNumber: number, nightId: string, nightLabel: string, grade: string,
 *   stamp: string, tone: 'calm'|'good'|'warning'|'danger', trouble: number,
 *   rows: Array<{ key: string, label: string, value: number|string }>,
 *   notes: string[], title: string, subtitle: string
 * }}
 */
export function morningReportFor({
  nightStats = null, day = 1, farmSummary = null, watcherVanished = false, fromFail = false,
} = {}) {
  const s = { ...createNightStats(), ...(nightStats ?? {}) };
  const nightNumber = Math.max(1, (Number(day) || 1) - 1);
  const nightId = typeof s.forecastId === 'string' && s.forecastId !== '' ? s.forecastId : 'quiet';
  const nightLabel = NIGHT_LABELS[nightId] ?? 'Night';
  const blighted = Math.max(0, Number(s.blightedCrops) || 0);
  const destroyed = Math.max(0, Number(s.destroyedCrops) || 0);
  const torches = Math.max(0, Number(s.torchesSnuffed) || 0);
  const monsters = Math.max(0, Number(s.monstersKilled) || 0);
  const hits = Math.max(0, Number(s.hitsTaken) || 0);
  const sold = Math.max(0, Number(farmSummary?.sold) || 0);
  const trouble = destroyed * 2 + blighted + torches + hits * 2 + (s.wailerSeen === true ? 2 : 0) + (fromFail ? 4 : 0);

  let grade = 'All Quiet';
  let stamp = 'ALL QUIET';
  let tone = 'calm';
  if (fromFail === true || trouble >= 10) {
    grade = 'Survived the Dark';
    stamp = 'YOU MADE IT TO DAWN';
    tone = 'danger';
  } else if (trouble >= 5) {
    grade = 'A Hard Night';
    stamp = 'HELD ON';
    tone = 'warning';
  } else if (trouble >= 1) {
    grade = 'Held the Line';
    stamp = 'HELD THE LINE';
    tone = 'good';
  }

  const notes = [];
  if (s.wailerSeen === true) notes.push('The Wailer walked at midnight.');
  // M20 (Q-198): the Sunday-night Hollow Tide gets its own Morning Report note + subtitle tag.
  if (s.hollowTide === true) notes.push('The Hollow Tide rose — a Hollowed walked with it.');
  if (watcherVanished === true) notes.push('The watcher was gone with the dawn.');
  if (fromFail === true) notes.push('Vance carried you home before sunrise.');
  if ((Number(farmSummary?.ready) || 0) > 0 || (Number(farmSummary?.grown) || 0) > 0) {
    notes.push(`${Math.max(0, Number(farmSummary?.grown) || 0)} crops grew overnight; ${Math.max(0, Number(farmSummary?.ready) || 0)} ready to harvest.`);
  }

  return {
    day: Number(day) || 1,
    nightNumber,
    nightId,
    nightLabel,
    grade,
    stamp,
    tone,
    trouble,
    rows: [
      { key: 'crops', label: 'Crops blighted', value: blighted },
      { key: 'destroyed', label: 'Crops lost', value: destroyed },
      { key: 'torches', label: 'Torches snuffed', value: torches },
      { key: 'monsters', label: 'Night things turned back', value: monsters },
      { key: 'hits', label: 'Close calls', value: hits },
      { key: 'shipped', label: 'Goods shipped', value: `${sold}g` },
    ],
    notes,
    title: `Morning Report — Day ${Number(day) || 1}`,
    subtitle: `Night ${nightNumber} · ${nightLabel}${s.hollowTide === true ? ' · Hollow Tide' : ''}`,
  };
}
