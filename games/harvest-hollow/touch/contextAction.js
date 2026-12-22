/**
 * contextAction.js — Q-180: the pure read behind the touch strip's one smart primary action button.
 *
 * The old touch strip carried two right-thumb buttons side by side — `USE` (the Secondary Interact
 * helper: talk / read / inspect / harvest) and `TOOL` (virtual Space: swing the held tool or use
 * the held item, with hold-to-charge). On a portrait phone that stack of three circles (Lantern +
 * Use + Tool) covered the whole right edge of the field. This module decides, from the same facing
 * read the canvas prompt already uses, which ONE verb the primary button means right now:
 *
 *   - a facing prompt (talk / read / inspect) -> kind `interact`, label TALK / READ / INSPECT;
 *   - any other facing interactable (Q-181: chest -> OPEN, door -> ENTER, bed -> SLEEP, board ->
 *     READ, fallen tree -> INSPECT, forage -> PICK, stations/beacons/props/mine ladders -> USE)
 *     -> kind `interact`, so the primary opens the porch chest instead of swinging the held item;
 *   - a ready crop on the farm's facing tile  -> kind `interact`, label HARVEST;
 *   - otherwise the held slot's tool verb      -> kind `tool`, label TILL / WATER / SOW / MINE /
 *                                                CHOP / SWING, or USE for an item / empty hand.
 *
 * `interact` presses call the shell's Secondary Interact helper once on pointer-down; `tool`
 * presses ride the virtual Space held state exactly as the old TOOL button did (hold to charge).
 *
 * Q-180 combat rule: a live monster within 2 tiles (`combat: true`) only steals the primary away
 * from a conversational prompt when the player is actually holding the sword, and never steals an
 * unknown / escape-style prompt or a facing world interactable (chest, door, station) so the
 * primary can always be used to flee or shelter. While armed in combat the primary also skips the
 * HARVEST context in favour of the swing.
 *
 * DOM-free and headless-testable: no document, no engine, no state.
 *
 * @module touch/contextAction
 */

/** The short verb each held tool slot paints on the primary button. */
export const TOOL_ACTION_LABELS = Object.freeze({
  hoe: 'TILL',
  can: 'WATER',
  seeds: 'SOW',
  pickaxe: 'MINE',
  axe: 'CHOP',
  sword: 'SWING',
});

/** Q-181: the verb shown when the facing tile carries a world interactable (by `info.kind`). */
export const INTERACTABLE_ACTION_LABELS = Object.freeze({
  npc: 'TALK',
  board: 'READ',
  fallenTree: 'INSPECT',
  chest: 'OPEN',
  door: 'ENTER',
  bed: 'SLEEP',
  moonBloom: 'PICK',
  ghostCap: 'PICK',
  harvestTable: 'SHARE', // M20 (Q-198): the Sunday Harvest Table — share a held produce stack
});

/** Prompt verbs the combat rule may override while the sword is in hand. */
const COMBAT_OVERRIDABLE_VERBS = Object.freeze(['talk', 'read', 'inspect']);

/**
 * Parses the verb a HUD prompt asks for. Prompts are authored either `USE: Talk to Vance` (touch)
 * or `[E] Talk to Vance` (keyboard); anything else is an unknown prompt the smart action leaves to
 * the interact helper.
 * @param {string} promptText
 * @returns {'talk'|'read'|'inspect'|'other'|null}
 */
export function promptVerb(promptText) {
  if (typeof promptText !== 'string') return null;
  const prompt = promptText.trim();
  if (prompt === '') return null;
  const body = prompt.replace(/^(USE|\[E\])\s*:?\s*/i, '').trim();
  if (/^talk\b/i.test(body)) return 'talk';
  if (/^read\b/i.test(body)) return 'read';
  if (/^inspect\b/i.test(body)) return 'inspect';
  // M20 (Q-198): the Sunday Harvest Table prompt reads "Share at the Harvest Table" -> SHARE.
  if (/^share\b/i.test(body)) return 'share';
  return 'other';
}

/**
 * Resolves the primary button's action for the current facing read.
 *
 * @param {object} [context]
 * @param {string} [context.promptText=''] the shell's `state.promptText` for the facing tile
 * @param {boolean} [context.readyToHarvest=false] the farm's facing tile holds a ready crop
 * @param {string|null} [context.toolId=null] the selected slot's tool id (`hoe`, `can`, `seeds`,
 *   `pickaxe`, `axe`, `sword`) when the slot actually holds that gear; null for items / empty hand
 * @param {string|null} [context.interactable=null] Q-181: the facing world interactable's kind
 *   (`chest`, `door`, `bed`, `beacon`, `station`, `board`, `fallenTree`, `moonBloom`, `ghostCap`,
 *   `mine`, `object`, or any inspect prop kind) from the shell's facing scan; null when empty
 * @param {boolean} [context.combat=false] a live monster stands within 2 tiles
 * @returns {{ kind: 'interact'|'tool', label: string }}
 */
export function contextAction({
  promptText = '',
  readyToHarvest = false,
  toolId = null,
  interactable = null,
  combat = false,
} = {}) {
  const verb = promptVerb(promptText);
  const labels = { talk: 'TALK', read: 'READ', inspect: 'INSPECT', share: 'SHARE', other: 'USE' };
  const swordInHand = toolId === 'sword';
  const facing = typeof interactable === 'string' && interactable.length > 0 ? interactable : null;

  // Q-180 combat rule: only the sword-in-hand swing overrides a prompt, and only a conversational
  // one — an unknown/escape prompt keeps its interact meaning so the player can always leave.
  if (verb !== null) {
    if (combat === true && swordInHand && COMBAT_OVERRIDABLE_VERBS.includes(verb)) {
      return { kind: 'tool', label: TOOL_ACTION_LABELS.sword };
    }
    return { kind: 'interact', label: labels[verb] };
  }
  // Q-181: any facing world interactable (chest, door, bed, station, sign, forage, mine ladder…)
  // takes the primary as an interact press — before the combat swing — so a held sword never
  // stops the player opening the chest or entering a door. Unknown inspect props answer USE.
  if (facing !== null) {
    const label = INTERACTABLE_ACTION_LABELS[facing] ?? 'USE';
    return { kind: 'interact', label };
  }
  if (combat === true && swordInHand) return { kind: 'tool', label: TOOL_ACTION_LABELS.sword };
  if (readyToHarvest === true) return { kind: 'interact', label: 'HARVEST' };
  if (toolId != null && Object.prototype.hasOwnProperty.call(TOOL_ACTION_LABELS, toolId)) {
    return { kind: 'tool', label: TOOL_ACTION_LABELS[toolId] };
  }
  return { kind: 'tool', label: 'USE' };
}
