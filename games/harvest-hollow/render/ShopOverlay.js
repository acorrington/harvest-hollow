/**
 * ShopOverlay.js — the blacksmith's counter: tool upgrades, upgrade receipt, and the furnace's
 * smelting seam. It is the shell's answer to the three things the source drives from Clint's
 * shop and the furnace, none of which is ported: the shop menus (`StardewValley.Menus`),
 * `Tool.actionWhenPurchased`'s ClintUpgrade branch (Tool.cs L873-894), and the furnace recipe
 * (Event.cs L11009-11012; `Furnace.cs` has no file in `Source Code/`).
 *
 * What each row stands in for:
 *
 *   - **Upgrade rows** — `Tool.CanBuyItem`/`actionWhenPurchased` (Tool.cs L863-894): one row per
 *     hotbar tool the source's gate admits (Axe/Pickaxe/Hoe/WateringCan, L865 — the demo's
 *     `UPGRADE_SLOTS` below), priced by the ported {@link getToolUpgradeData}
 *     (ShopBuilder.js). Buying pays gold + the trade bars, queues the tool
 *     (`farmer.toolBeingUpgraded`) and starts the two-day countdown (`daysLeftForToolUpgrade = 2`,
 *     L890) — the countdown itself ticks in `ADVANCE_DAY` via the ported `Farmer.dayupdate`.
 *   - **Receipt row** — `GameLocation.blacksmith` (GameLocation.cs L10956-10999): once the
 *     countdown reaches zero the queued tool comes home. The source's destination is the unified
 *     items-and-tools inventory (`addItemToInventoryBool`, L10983); the demo splits the hotbar
 *     out, so receipt swaps the queued tool into its hotbar slot — the same observable outcome
 *     (old tool out, new tool in hand, two days later), pinned in `references/quirks.md`.
 *   - **Smelt rows** — the furnace's recipe (Event.cs L11009-11012): 5 ore -> 1 bar, from the
 *     frozen {@link SMELTING_RECIPES} table. The source's furnace also burns 1 coal per bar; no
 *     ported code consumes coal, so the demo's seam takes ore only (quirks.md).
 *   - **Sword row** (Milestone 4, Chunk 5) — the forging ladder's next rung, from the headless
 *     {@link ../../../js/tools/swordForge.js} table: Rusty Sword -> Steel Sword (400g + 5 Iron
 *     Bars), Steel Sword -> Warded Sword (500g + 3 Gold Bars + 3 Shadow Dust + 2 Moon-Blooms).
 *     No C# counterpart (the source's sword ladder is unported `Game1.weaponData`): demo content,
 *     pinned in `references/quirks.md` (Q-147). Unlike the tool upgrades there is **no two-day
 *     queue** — the blade swaps in place, immediately.
 *   - **Supply row** (Milestone 2) — one flask of {@link LANTERN_OIL}, the lantern's purchasable
 *     fuel. No C# counterpart (the source has no lantern): demo content, pinned in
 *     `references/quirks.md`. The flask lands in the pack; the shell's `KeyO` drinks it.
 *
 * While open the overlay holds the engine paused under the `'prompt'` reason and swallows every
 * key, exactly like the mine prompt. It is registered as a raw key listener *before* the hotkey
 * listener for the same reason (InputManager folds listeners in registration order and breaks at
 * the first `true`, InputManager.js L664-672).
 *
 * Host-side module (the audit's host detection covers `src/games/`). The state maths below are
 * pure and exported so the headless suite pins them without a DOM; the factory is DOM-safe like
 * the Debug Inspector and the mine prompt: with no `document` — or a partial stub without a
 * `body`, as the headless engine test installs — it answers `null`.
 *
 * @module render/ShopOverlay
 */

import { getToolUpgradeData } from '../../../js/shops/ShopBuilder.js';
import { UPGRADE_TIER } from '../../../js/tools/Tool.js';
import { TOOL_ORDER } from '../constants.js';
import { createDebrisItem, DROP_CATALOG, SMELTING_RECIPES } from '../ruleset/itemCatalog.js';
// Milestone 4 (Chunk 5 Part C): the sword forging ladder — the headless table and both
// transactions (`js/tools/swordForge.js`), plus the tier names the row labels read.
import { SWORD_TIERS } from '../../../js/tools/swordTiers.js';
import { canForgeUpgrade, executeForgeUpgrade } from '../../../js/tools/swordForge.js';
// Milestone 3: the scan helpers live headless now (`js/items/InventoryOps.js`), so the shops,
// errands and hotbar share one set instead of each re-deriving the loop. Re-exported under the
// names `game.js` already imports (`KeyO`'s oil consumption), so the shell's import path does not
// change — only the implementation moves.
import { countStacks, consumeStacks } from '../../../js/items/InventoryOps.js';
export { countStacks, consumeStacks };
// Milestone 2: the lantern-oil supply row builds its grant the way `tryCraft` does (game.js) —
// an `Object` handed to `addItemToInventoryBool` (Farmer.cs L4482), stacking like any catalog item.
import { Object as StObject } from '../../../js/objects/Object.js';

/**
 * Milestone 2: the `Lantern Oil` consumable — the forge's supply row. The source has no lantern
 * (the lantern is this project's), so the item has no real Stardew counterpart: the qualified id
 * `(O)441` and the 75g price are demo content choices, pinned in `references/quirks.md`. One flask
 * refills {@link OIL_REFILL} (50) of the lantern's 100 fuel — half a night's burn.
 * @type {{ qualifiedItemId: string, name: string, price: number }}
 */
export const LANTERN_OIL = Object.freeze({
  qualifiedItemId: '(O)441',
  name: 'Lantern Oil',
  price: 75,
});

/**
 * The hotbar slots the source's purchase gate admits (Tool.cs L865: `Axe || Pickaxe || Hoe ||
 * WateringCan`), in hotbar order. The seed slot and the sword are not tools Clint upgrades, and
 * the generic-tool arm (L865, `indexOfMenuItemView` 13-16) has no demo counterpart.
 * @type {ReadonlyArray<string>}
 */
export const UPGRADE_SLOTS = Object.freeze(['hoe', 'can', 'pickaxe', 'axe']);

/**
 * The bars one smelt consumes and the trade amount a tool upgrade asks for — both 5, and the
 * source agrees on the number twice: the furnace recipe (Event.cs L11009-11012) and
 * `ShopBuilder.GetToolUpgradeData`'s fixed `TradeItemAmount = 5` (ShopBuilder.cs L150).
 */
export const SMELT_AMOUNT = 5;

/**
 * `Tool.upgradeLevel` -> tier name, built from the exported {@link UPGRADE_TIER} exactly as
 * `Tool.js` builds its own private `TIER_NAMES` (Tool.js L63-65). The source's tier names live
 * in the unported `Tool` statics (L36-44); this is the same map, derived.
 */
const TIER_LABELS = Object.freeze(
  Object.fromEntries(Object.entries(UPGRADE_TIER).map(([name, level]) => [level, name])),
);

/**
 * The display name of a tier level: `'copper'` at 1, `'iridium'` at 4. Anything else answers a
 * neutral `tier N` rather than lying about a tier that does not exist.
 * @param {number} level
 * @returns {string}
 */
export function tierLabel(level) {
  return TIER_LABELS[level] ?? `tier ${level}`;
}

/**
 * The display name of a qualified item id from the demo's catalog, or the id itself when the
 * catalog knows nothing about it (the same fallback posture `createDebrisItem` takes).
 * @param {string} qualifiedItemId
 * @returns {string}
 */
export function itemName(qualifiedItemId) {
  // Milestone-3 special case: `(O)441` Lantern Oil is deliberately outside `DROP_CATALOG` (Q-143),
  // but it is real townsfolk vocabulary — Clara sells it, presses it and the Notice Board's
  // Roadside Lamps row asks for it. Fall back to the pinned table's name before the raw id.
  if (qualifiedItemId === LANTERN_OIL.qualifiedItemId) return LANTERN_OIL.name;
  return DROP_CATALOG[qualifiedItemId]?.name ?? qualifiedItemId;
}

/**
 * Words up a forge recipe's material list — `"5x Iron Bar"`, `"3x Gold Bar + 3x Shadow Dust + 2x
 * Moon-Bloom"` — for the sword row's detail. The headless table carries bare ids; the names come
 * from {@link itemName} (the catalog, with the Lantern Oil fallback), so this is the shell's half of
 * the naming the headless module deliberately stays out of.
 *
 * @param {Record<string, number>} inputs qualified item id -> count
 * @returns {string} the `"<n>x <name>"` list, `" + "`-joined
 */
function ingredientList(inputs) {
  return Object.entries(inputs)
    .map(([itemId, count]) => `${count}x ${itemName(itemId)}`)
    .join(' + ');
}

/**
 * The upgrade offer for one hotbar slot, or `null` when the slot is not upgradeable.
 *
 * The tool data handed to the ported {@link getToolUpgradeData} is the demo's stand-in for the
 * source's `GetToolData()` (Tool.cs L879) — the `Data/Tools` pack is unported, and the two
 * tables in ShopBuilder.js carry the whole upgrade surface. `conventionalUpgradeFrom` is the
 * slot id: the source's `RequireToolId` is the predecessor tool's id, and the demo's identity
 * for a tool is its hotbar slot, so the `containsId` scan answers against the hotbar rather
 * than `player.items` (the tools are not inventory items here).
 *
 * @param {object} farmer the shop's customer (unused directly; the offer is a pure table read)
 * @param {object} player the demo `Player` — reads `player.hotbar`
 * @param {string} slotId a key of {@link UPGRADE_SLOTS}
 * @returns {{ held: object, offer: object, nextTier: number }|null}
 */
export function upgradeOfferFor(farmer, player, slotId) {
  const held = player?.hotbar?.[slotId];
  if (!held) return null;
  if (held.upgradeLevel >= UPGRADE_TIER.iridium) return null; // L865's gate has nothing above iridium
  const toolData = {
    upgradeLevel: held.upgradeLevel + 1, // the level being upgraded TO (ShopBuilder.cs L148)
    conventionalUpgradeFrom: slotId, // L147: `RequireToolId` — the predecessor this demo upgrades from
    upgradeFrom: null, // L140: no special `UpgradeFrom` entries exist in the demo
  };
  // The viewer is the `player` — the hotbar is where the demo's tools live, so the injected
  // scan answers against it (the source's `player.Items.ContainsId`, L171, second half).
  const offer = getToolUpgradeData(toolData, player, {
    containsId: (viewer, requireToolId) => viewer?.hotbar?.[requireToolId] != null,
  });
  return offer ? { held, offer, nextTier: held.upgradeLevel + 1 } : null;
}

/**
 * Buy the upgrade for one slot: pay gold, consume the trade bars, queue the tool and start the
 * countdown — `Tool.actionWhenPurchased("ClintUpgrade")` (Tool.cs L873-894) with the shop's own
 * money handling (unported) reduced to a direct wallet spend.
 *
 * The predecessor-tool removal (Tool.cs L879-887) is deliberately NOT reproduced: the source
 * looks the old tool up through `Items.GetById(previousToolId)`, and the demo's tools live in
 * the hotbar rather than `player.items`, so the literal scan finds nothing and the old tool
 * stays in hand until receipt swaps it. The net observable state — old tool out, new tool in
 * hand, two days later, gold and bars spent — is identical (Q-142 in `references/quirks.md`).
 *
 * @param {object} farmer the buyer (mutated: money, items, toolBeingUpgraded, countdown)
 * @param {object} player the demo `Player` (reads `player.hotbar`)
 * @param {string} slotId a key of {@link UPGRADE_SLOTS}
 * @returns {{ ok: boolean, reason?: string, tool?: object, price?: number, bars?: object }}
 */
export function purchaseUpgrade(farmer, player, slotId) {
  // Tool.cs L865/L875: one tool at a time — `toolBeingUpgraded == null` gates the whole purchase.
  if (farmer.toolBeingUpgraded != null) return { ok: false, reason: 'A tool is already at the forge.' };
  const entry = upgradeOfferFor(farmer, player, slotId);
  if (!entry) return { ok: false, reason: 'No upgrade available for that tool.' };
  const { held, offer } = entry;
  const barQid = `(O)${offer.tradeItemId}`; // L149 carries the unqualified id; the catalog keys qualified
  // The shop's money handling is unported, so the wallet spend is direct. The `money` setter only
  // raises `totalMoneyEarned` on an increase (Farmer.cs L2003-2006), so a decrease is clean.
  if (farmer.money < offer.price) return { ok: false, reason: 'Not enough gold.' };
  if (countStacks(farmer.items, barQid) < offer.tradeItemAmount) {
    return { ok: false, reason: `Not enough ${itemName(barQid)}.` };
  }
  farmer.money -= offer.price;
  const bars = { itemId: barQid, amount: offer.tradeItemAmount };
  consumeStacks(farmer.items, barQid, offer.tradeItemAmount);
  // L889: `toolBeingUpgraded.Value = getOne()` — a fresh tool of the tier being upgraded to.
  // `held.constructor` is the slot's own class (Hoe/WateringCan/Pickaxe/Axe, all
  // `(upgradeLevel, options)`), so the queued tool is built the same way the hotbar builds it.
  const queued = new held.constructor(held.upgradeLevel + 1);
  // Demo-only stamp: where receipt puts this tool. The source's destination is the unified
  // items-and-tools inventory; the demo's hotbar is the tool surface, and the frozen hotbar
  // object is rebuilt around the swap rather than mutated.
  queued.hotbarSlot = slotId;
  farmer.toolBeingUpgraded = queued;
  farmer.daysLeftForToolUpgrade = 2; // L890: two days at the forge
  return { ok: true, tool: queued, price: offer.price, bars };
}

/**
 * Receive the queued tool once its countdown is done — `GameLocation.blacksmith`'s receipt
 * branch (GameLocation.cs L10969-10984). The source's free-inventory-slot gate (L10971) does
 * not apply: the demo's tool lands in a hotbar slot that always exists. When the upgraded slot
 * is the one in hand, the hand cache (`player.currentTool`) is refreshed with it.
 *
 * @param {object} farmer the receiver (mutated: toolBeingUpgraded cleared)
 * @param {object} player the demo `Player` — its hotbar receives the tool
 * @returns {{ ok: boolean, reason?: string, tool?: object, slot?: string }}
 */
export function receiveUpgradedTool(farmer, player) {
  const tool = farmer.toolBeingUpgraded;
  if (tool == null) return { ok: false, reason: 'Nothing is at the forge.' };
  if (farmer.daysLeftForToolUpgrade > 0) {
    return { ok: false, reason: `The tool is not ready for ${farmer.daysLeftForToolUpgrade} more day(s).` };
  }
  farmer.toolBeingUpgraded = null; // L10974
  // L10975 `hasReceivedToolUpgradeMessageYet = false` and L10976 `holdUpItemThenMessage(tool)`:
  // both belong to the unported message system and are skipped.
  const slot = tool.hotbarSlot;
  const slotIndex = slot != null ? TOOL_ORDER.indexOf(slot) : -1;
  // Milestone 3's unified inventory: the tool slot IS `items.items[slotIndex]`, so the write is
  // a plain slot swap — the source's own destination (L10983 `addItemToInventoryBool(tool)` into
  // the items-and-tools inventory), and the frozen compat view's getter shows it through without
  // a rebuild. The `items != null` branch keeps the legacy frozen-spread path below for the
  // headless suites' plain `{ hotbar }` fakes (verify-progression pins `Object.isFrozen`).
  if (slotIndex >= 0 && player?.items != null) {
    const prev = player.items.items[slotIndex];
    player.items.items[slotIndex] = tool;
    // Refresh the hand when the upgraded slot is the one being held: `Player.selectSlot`
    // caches `currentTool` from the live slot, so a re-select picks the new tier up; a plain
    // player object (the headless suites') gets the direct cache write instead.
    if (player.currentTool === prev || player.tool === slot) {
      if (typeof player.selectSlot === 'function') player.selectSlot(slotIndex);
      else player.currentTool = tool;
    }
    return { ok: true, tool, slot };
  }
  if (slot != null && player?.hotbar) {
    // Legacy receipt (a player without `items`): the hotbar is frozen, so the swap rebuilds the
    // object — `Player.js` reads `player.hotbar` live, so the reassignment is the whole seam.
    player.hotbar = Object.freeze({ ...player.hotbar, [slot]: tool });
    if (player.tool === slot) {
      if (typeof player.selectTool === 'function') player.selectTool(slot);
      else player.currentTool = tool;
    }
    return { ok: true, tool, slot };
  }
  // No slot stamp (a host-queued tool): the source's own destination — the inventory.
  farmer.addItemToInventoryBool?.(tool); // L10983
  return { ok: true, tool, slot: null };
}

/**
 * Smelt one batch of ore into its bar — the furnace recipe (Event.cs L11009-11012) with the
 * unported coal cost omitted (no ported code consumes coal — Q-136 in `references/quirks.md`). The grant is the
 * ported {@link receiveUpgradedTool}'s sibling: `addItemToInventoryBool` (L10983's call, here
 * for the bar the furnace hands back). The grant is conditional — a full inventory with no
 * mergeable bar stack refuses it (`addItemToInventoryBool` answers whether the item landed,
 * Farmer.cs L4400-4432) — and the ore is refunded on refusal, so a failed smelt never
 * destroys the batch. The exact-5-ore case always lands: the exhausted slot is the grant's
 * landing spot (Q-136 pins both halves).
 *
 * @param {object} farmer the smelter (mutated: ore consumed, bar granted or ore refunded)
 * @param {string} oreQid a key of {@link SMELTING_RECIPES}, qualified (`"(O)378"`)
 * @returns {{ ok: boolean, reason?: string, bar?: object }}
 */
export function smeltOre(farmer, oreQid) {
  const barQid = SMELTING_RECIPES[oreQid];
  if (!barQid) return { ok: false, reason: 'Nothing smelts that ore.' };
  if (countStacks(farmer.items, oreQid) < SMELT_AMOUNT) {
    return { ok: false, reason: `Need ${SMELT_AMOUNT} ${itemName(oreQid)}.` };
  }
  consumeStacks(farmer.items, oreQid, SMELT_AMOUNT);
  // The bar item the furnace hands back: the catalog builder the debris path uses
  // (`createDebrisItem`, itemCatalog.js), stack 1 — bars do not stack with ore.
  const bar = createDebrisItem(barQid, 1);
  // The grant answers whether it landed (Farmer.cs L4429); `undefined` (a duck-typed farmer
  // without the method) keeps the old fire-and-forget behaviour.
  const granted = farmer.addItemToInventoryBool?.(bar);
  if (granted === false) {
    // Refund: the remaining stacks absorb the batch (they lost exactly what is returned, so
    // the room is there) or the slot the exhaustion nulled refills — the batch comes back
    // whole, and the smelt refuses instead of destroying it.
    farmer.addItemToInventoryBool?.(createDebrisItem(oreQid, SMELT_AMOUNT));
    return { ok: false, reason: 'No room for the bar — the ore is back.' };
  }
  return { ok: true, bar };
}

/**
 * Buy one flask of {@link LANTERN_OIL} — the counter's supply row. The source has no lantern, so
 * this row has no C# counterpart (pinned in `references/quirks.md` as demo content): the shape is
 * the upgrade row's, minus the trade bars — gold out, one stackable `Object` in. The grant is the
 * smelt row's: `addItemToInventoryBool` answers whether the item landed (Farmer.cs L4400-4432),
 * and a refusal refunds the gold so a failed purchase never destroys money. The flask lands in
 * the pack, not the lantern — the shell's `KeyO` consumes it (see `refillLantern` in
 * `js/lighting/Lantern.js`), so the counter never needs to know the lantern's fuel state.
 *
 * @param {object} farmer the buyer (mutated: money, items)
 * @returns {{ ok: boolean, reason?: string, price?: number }}
 */
export function purchaseOil(farmer) {
  if (farmer.money < LANTERN_OIL.price) return { ok: false, reason: 'Not enough gold.' };
  farmer.money -= LANTERN_OIL.price;
  // The grant item, built the way `tryCraft` builds a craft output (game.js): an `Object` so it
  // stacks to 999 like any catalog item. `(O)441` is not in `DROP_CATALOG`, so the direct build
  // carries the name the row sells — `createDebrisItem` would fall back to 'Curio'.
  const oil = new StObject({ name: LANTERN_OIL.name, qualifiedItemId: LANTERN_OIL.qualifiedItemId, stack: 1 });
  const granted = farmer.addItemToInventoryBool?.(oil);
  if (granted === false) {
    farmer.money += LANTERN_OIL.price; // refund: the pack was full, the gold comes back
    return { ok: false, reason: 'No room for the oil — your gold is back.' };
  }
  return { ok: true, price: LANTERN_OIL.price };
}

/**
 * The whole shop state in one pure read: what the counter offers right now, with no DOM and no
 * mutation. The overlay renders it; the headless suite pins it.
 *
 * @param {object} farmer `session.state.farmer` — money, items, the forge queue
 * @param {object} player the demo `Player` — the hotbar's tools and the weapon slot (in the demo
 *   `session.state.farmer === player`, so the sword read's wallet and pack are this same object's)
 * @returns {{
 *   receipt: { tool: object, slot: string|null }|null,
 *   forge: { tool: object, daysLeft: number }|null,
 *   upgrades: Array<{ slotId: string, held: object, offer: object, nextTier: number, affordable: boolean }>,
 *   smelting: Array<{ oreQid: string, barQid: string, have: number }>,
 *   sword: ReturnType<typeof canForgeUpgrade>,
 *   supplies: { oil: { affordable: boolean } },
 * }}
 */
export function shopState(farmer, player) {
  const receipt =
    farmer.toolBeingUpgraded != null && farmer.daysLeftForToolUpgrade <= 0
      ? { tool: farmer.toolBeingUpgraded, slot: farmer.toolBeingUpgraded.hotbarSlot ?? null }
      : null;
  const forge =
    farmer.toolBeingUpgraded != null && farmer.daysLeftForToolUpgrade > 0
      ? { tool: farmer.toolBeingUpgraded, daysLeft: farmer.daysLeftForToolUpgrade }
      : null;
  const upgrades = [];
  // Tool.cs L865: no second purchase while one tool is at the forge.
  if (farmer.toolBeingUpgraded == null) {
    for (const slotId of UPGRADE_SLOTS) {
      const entry = upgradeOfferFor(farmer, player, slotId);
      if (!entry) continue;
      const barQid = `(O)${entry.offer.tradeItemId}`;
      upgrades.push({
        slotId,
        held: entry.held,
        offer: entry.offer,
        nextTier: entry.nextTier,
        affordable: farmer.money >= entry.offer.price && countStacks(farmer.items, barQid) >= entry.offer.tradeItemAmount,
      });
    }
  }
  const smelting = [];
  for (const [oreQid, barQid] of Object.entries(SMELTING_RECIPES)) {
    const have = countStacks(farmer.items, oreQid);
    if (have >= SMELT_AMOUNT) smelting.push({ oreQid, barQid, have });
  }
  // Milestone 4 (Chunk 5): the sword forging ladder's read — the headless table answers whether the
  // held blade has a next rung and what it is short of. `player` owns the weapon slot (and in the
  // demo IS the farmer, so the wallet and pack it reads are the same object's).
  const sword = canForgeUpgrade(player);
  // Milestone 2: the supply row is always offered — the lantern outlives every other economy in
  // the demo, and the counter is the only place oil comes from (beacons top up free, but only
  // when the lantern is already in hand).
  const supplies = { oil: { affordable: farmer.money >= LANTERN_OIL.price } };
  return { receipt, forge, upgrades, smelting, sword, supplies };
}

/**
 * Builds the shop overlay. Call {@link open} (the shell, on `KeyB`) to show it; {@link isOpen}
 * and {@link destroy} round out the surface.
 *
 * @param {Object} options
 * @param {object} options.engine the running `GameEngine` — `pause`/`resume` under `'prompt'`, and the
 *   raw key listener the rows read
 * @param {import('../../../engine/GameSession.js').GameSession} options.session the command bus — the
 *   farmer it carries is the shop's customer
 * @param {object} options.player the demo `Player` — the hotbar whose tools the counter offers
 * @param {(text: string) => void} [options.toast] the shell's toast, for action feedback
 * @returns {{ root: HTMLElement, open: () => void, close: () => void,
 *            isOpen: () => boolean, destroy: () => void }|null}
 */
export function createShopOverlay({ engine, session, player, toast }) {
  // DOM-safe: a real browser has `document.body`; the headless engine test installs a stub document
  // without one, and the overlay must not throw there (the mine prompt's pattern).
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return null;
  }

  /** @type {boolean} */
  let open_ = false;
  /** @type {Array<{ label: string, detail: string, enabled: boolean, run: () => void }>} */
  let rows = [];
  /** @type {number} */
  let highlight = 0;

  // --- DOM -------------------------------------------------------------------------
  const root = document.createElement('div');
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(8,10,8,0.55)',
    zIndex: '55',
    userSelect: 'none',
  });

  const card = document.createElement('div');
  Object.assign(card.style, {
    // Milestone 6 (blocker 3): narrow-portrait width — `min(max, 100vw - 32px)` keeps
    // the card inside a 320px phone; the old hard minWidth overflowed it.
    width: 'min(420px, calc(100vw - 32px))',
    minWidth: '0',
    maxWidth: '420px',
    padding: '16px 18px',
    background: 'rgba(14,18,13,0.96)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '8px',
    color: '#e8dcc4',
    font: '13px ui-monospace, "Cascadia Mono", Consolas, monospace',
  });
  root.appendChild(card);

  // Milestone 6 (blocker 3): the title row carries the >= 44 px X close button — the
  // touch player's way out of the card (the keyboard paths below still work). The row
  // takes over the title's old bottom margin.
  const titleRow = document.createElement('div');
  Object.assign(titleRow.style, {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    marginBottom: '4px',
  });
  const title = document.createElement('div');
  Object.assign(title.style, {
    fontWeight: 'bold',
    letterSpacing: '1px',
    color: '#f0e6d6',
  });
  const closeX = document.createElement('button');
  Object.assign(closeX.style, {
    minWidth: '44px',
    minHeight: '44px',
    flexShrink: '0',
    background: 'rgba(240,230,214,0.08)',
    border: '1px solid rgba(240,230,214,0.25)',
    borderRadius: '6px',
    color: '#e8dcc4',
    font: 'bold 16px ui-monospace, "Cascadia Mono", Consolas, monospace',
    cursor: 'pointer',
  });
  closeX.textContent = 'X';
  closeX.setAttribute('aria-label', 'Close');
  closeX.addEventListener('click', close);
  titleRow.appendChild(title);
  titleRow.appendChild(closeX);
  card.appendChild(titleRow);

  const purse = document.createElement('div');
  Object.assign(purse.style, {
    color: '#e8c56a',
    marginBottom: '10px',
    fontSize: '12px',
  });
  card.appendChild(purse);

  const body = document.createElement('div');
  Object.assign(body.style, {
    marginBottom: '10px',
    maxHeight: '50vh',
    overflowY: 'auto',
  });
  card.appendChild(body);

  const hint = document.createElement('div');
  Object.assign(hint.style, {
    color: '#9c8f7d',
    borderTop: '1px solid rgba(240,230,214,0.15)',
    paddingTop: '8px',
    fontSize: '11px',
  });
  card.appendChild(hint);

  document.body.appendChild(root);

  // --- Actions ---------------------------------------------------------------------
  const farmer = () => session.state.farmer;

  function say(text) {
    if (typeof toast === 'function') toast(text);
  }

  /** Run a row's action, then re-read the shop so the card shows the new state. */
  function take(row) {
    if (!row || !row.enabled) return;
    const result = row.run();
    if (result && result.ok === false) {
      say(result.reason ?? 'The counter refused.');
    } else if (result && result.ok) {
      say(row.doneText ?? 'Done.');
    }
    buildRows();
    render();
  }

  function buildRows() {
    const f = farmer();
    if (!f) {
      rows = [];
      return;
    }
    const next = [];
    const s = shopState(f, player);
    if (s.receipt) {
      next.push({
        label: `Receive your ${s.receipt.tool.name}`,
        detail: 'ready',
        enabled: true,
        doneText: `Your ${s.receipt.tool.name} is back in hand.`,
        run: () => receiveUpgradedTool(f, player),
      });
    }
    if (s.forge) {
      next.push({
        label: `${s.forge.tool.name} is at the forge`,
        detail: `${s.forge.daysLeft} more day(s)`,
        enabled: false,
        run: () => ({}),
      });
    }
    for (const up of s.upgrades) {
      const barQid = `(O)${up.offer.tradeItemId}`;
      next.push({
        label: `Upgrade ${up.held.name} → ${tierLabel(up.nextTier)}`,
        detail: `${up.offer.price}g + ${up.offer.tradeItemAmount}x ${itemName(barQid)}${up.affordable ? '' : ' (short)'}`,
        enabled: up.affordable,
        doneText: `The forge takes your ${up.held.name} — back in two days.`,
        run: () => purchaseUpgrade(f, player, up.slotId),
      });
    }
    for (const sm of s.smelting) {
      next.push({
        label: `Smelt ${SMELT_AMOUNT}x ${itemName(sm.oreQid)} → 1x ${itemName(sm.barQid)}`,
        detail: `${sm.have} carried`,
        enabled: true,
        doneText: `One ${itemName(sm.barQid)} out of the furnace.`,
        run: () => smeltOre(f, sm.oreQid),
      });
    }
    // Milestone 4 (Chunk 5): the sword forging ladder's row — the next rung above the held blade.
    // The headless table answers whether there is one and what it is short of; the spend is the same
    // transaction the headless suite pins, run against `player` (the weapon slot's owner, and in the
    // demo the farmer itself). No two-day queue: the blade swaps in place.
    if (s.sword.recipe) {
      const fromName = SWORD_TIERS[s.sword.recipe.from].name;
      const toName = SWORD_TIERS[s.sword.recipe.to].name;
      next.push({
        label: `Forge ${fromName} → ${toName}`,
        detail: `${s.sword.recipe.gold}g + ${ingredientList(s.sword.recipe.inputs)}${s.sword.affordable ? '' : ' (short)'}`,
        enabled: s.sword.ok,
        doneText: `The ${toName} is in your hand — the old blade is gone.`,
        run: () => executeForgeUpgrade(player),
      });
    }
    // Milestone 2: the supply row — lantern oil, the lantern's only purchasable fuel. One flask
    // is {@link OIL_REFILL} (50) fuel when the shell's KeyO drinks it; half a night's burn.
    next.push({
      label: 'Buy Lantern Oil',
      detail: `${LANTERN_OIL.price}g${s.supplies.oil.affordable ? '' : ' (short)'}`,
      enabled: s.supplies.oil.affordable,
      doneText: 'A flask of lantern oil for the dark.',
      run: () => purchaseOil(f),
    });
    rows = next;
    if (highlight >= rows.length) highlight = Math.max(0, rows.length - 1);
  }

  // --- Key listener ------------------------------------------------------------------
  // Registered once at creation, so it folds *before* the hotkey listener game.js adds later:
  // while the shop is open this listener takes every key (returns true), and the hotkeys never
  // see them. Hidden, it returns false and the fold falls through.
  const removeKeyListener = engine.input.addKeyListener((event) => {
    if (!open_) return false;
    const code = event.code;
    if (code === 'Escape' || code === 'KeyB') {
      close();
      return true;
    }
    if (code === 'ArrowUp' || code === 'ArrowLeft') {
      if (rows.length > 0) highlight = (highlight - 1 + rows.length) % rows.length;
      render();
      return true;
    }
    if (code === 'ArrowDown' || code === 'ArrowRight') {
      if (rows.length > 0) highlight = (highlight + 1) % rows.length;
      render();
      return true;
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      take(rows[highlight]);
      return true;
    }
    if (/^(Digit|Numpad)[0-9]$/.test(code)) {
      const digit = Number(code.slice(-1));
      if (Number.isInteger(digit) && digit >= 1 && digit <= rows.length) {
        highlight = digit - 1;
        take(rows[highlight]);
      }
      return true;
    }
    return true; // swallow everything else while the counter is up
  });

  // --- Render -------------------------------------------------------------------------
  function render() {
    const f = farmer();
    title.textContent = 'THE FORGE';
    purse.textContent = f ? `${f.money}g` : '';
    body.textContent = '';
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = 'Nothing to do — bring ore or bars.';
      Object.assign(empty.style, { color: '#9c8f7d' });
      body.appendChild(empty);
    } else {
      rows.forEach((row, index) => {
        const line = document.createElement('div');
        Object.assign(line.style, {
          display: 'flex',
          justifyContent: 'space-between',
          gap: '10px',
          padding: '4px 8px',
          borderRadius: '4px',
          cursor: row.enabled ? 'pointer' : 'default',
          background: index === highlight ? 'rgba(240,230,214,0.16)' : 'transparent',
          color: !row.enabled ? '#6f6659' : index === highlight ? '#f0e6d6' : '#b7ab9a',
        });
        const label = document.createElement('span');
        label.textContent = `${index + 1}. ${row.label}`;
        const detail = document.createElement('span');
        detail.textContent = row.detail;
        line.appendChild(label);
        line.appendChild(detail);
        if (row.enabled) {
          line.addEventListener('click', () => {
            highlight = index;
            take(row);
          });
        }
        body.appendChild(line);
      });
    }
    hint.textContent = 'Digits / arrows select · Enter takes the row · Esc or B closes';
  }

  function open() {
    open_ = true;
    highlight = 0;
    buildRows();
    root.style.display = 'flex';
    engine.pause('prompt'); // the counter holds the world still, like the source's shop menu
    render();
  }

  function close() {
    if (!open_) return;
    open_ = false;
    root.style.display = 'none';
    engine.resume('prompt');
  }

  // --- Public interface ----------------------------------------------------------------
  return {
    root,
    open,
    close,
    isOpen() {
      return open_;
    },
    destroy() {
      close();
      removeKeyListener(); // InputManager.addKeyListener returns the unsubscribe
      root.remove();
    },
  };
}