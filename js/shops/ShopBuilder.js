/**
 * ShopBuilder.js — `StardewValley.Internal.ShopBuilder`, reduced to the blacksmith's tool-upgrade
 * data: `GetToolUpgradeData` (ShopBuilder.cs L134-177) and its two price/material tables
 * (L181-191, L195-205).
 *
 * What is ported, and what stands in for what:
 *
 *   - The `ToolUpgradeData` class itself has **no file in `Source Code/`** — only its usage sites
 *     (ShopBuilder.cs L134-177, Tool.cs L879, ItemQueryResolver.cs L625). The ported entry shape is
 *     therefore `{ requireToolId, price, tradeItemId, tradeItemAmount }`, exactly the four fields
 *     L145-151 constructs. Its `Condition` field (read at L171 through `GameStateQuery`) is not
 *     carried: `GameStateQuery` is unported, and no demo upgrade entry sets a condition.
 *   - `ToolData` (the `tool` parameter's type — `UpgradeFrom` L140, `ConventionalUpgradeFrom`
 *     L141/L147, `UpgradeLevel` L148) is likewise unported; the port takes it as a plain object
 *     with those three fields, supplied by the shell's tool table.
 *   - `player.Items.ContainsId(...)` (L171) is unported — the ported `Inventory` (Inventory.js
 *     header L9-13) answers id queries by scanning `items`. The default `containsId` here does the
 *     same scan and compares `qualifiedItemId`, which is the answer `ContainsId` gives for the
 *     qualified ids the shell's tables use; a caller with a different id space injects its own (the demo's hotbar injection is pinned as `Q-138` in `references/quirks.md`).
 *   - `GetToolUpgradeConventionalTradeItem` (L195-205) is `private` in the source; it is exported
 *     here because the shell's shop overlay needs the material id to render the trade.
 *
 * The bar ids in the trade table are the source's literals (L199-202): `"334"` copper, `"335"`
 * iron, `"336"` gold, `"337"` iridium — the unqualified forms of `Object.copperBarQID` …
 * `iridiumBarQID` (`(O)334`…`(O)337`, Object.cs L141-147).
 *
 * @module shops/ShopBuilder
 */

/**
 * `ShopBuilder.GetToolUpgradeConventionalPrice(int level)` (ShopBuilder.cs L181-191): the gold
 * price of the conventional upgrade — the level being upgraded **to**.
 * @param {number} level - the tool's upgrade level after the upgrade (1-4 in practice).
 * @returns {number} gold; unknown levels answer 2000 (L189, the `_ =>` arm).
 */
export function getToolUpgradeConventionalPrice(level) {
  switch (level) {
    case 1:
      return 2000; // L185
    case 2:
      return 5000; // L186
    case 3:
      return 10000; // L187
    case 4:
      return 25000; // L188
    default:
      return 2000; // L189
  }
}

/**
 * `ShopBuilder.GetToolUpgradeConventionalTradeItem(int level)` (ShopBuilder.cs L195-205): the
 * unqualified item id of the conventional material the upgrade consumes — five of it (L150).
 * Private in the source; exported for the shell's shop overlay.
 * @param {number} level - the tool's upgrade level after the upgrade.
 * @returns {string} `"334"`…`"337"`; unknown levels answer `"334"` (L203).
 */
export function getToolUpgradeConventionalTradeItem(level) {
  switch (level) {
    case 1:
      return '334'; // L199: copper bar
    case 2:
      return '335'; // L200: iron bar
    case 3:
      return '336'; // L201: gold bar
    case 4:
      return '337'; // L202: iridium bar
    default:
      return '334'; // L203
  }
}

/**
 * `ShopBuilder.GetToolUpgradeData(ToolData tool, Farmer player)` (ShopBuilder.cs L134-177): the
 * upgrade entry the blacksmith offers for `tool`, or `null` when the player qualifies for none.
 *
 * The conventional entry (L141-164) is built first — price and material from the two tables above,
 * amount fixed at 5 (L150) — then concatenated ahead of `tool.upgradeFrom` (L160). The first entry
 * whose required predecessor tool the player carries (L171, second half) wins (L173). The
 * reconstructed entry shape (the class file is unported — `Q-137` in `references/quirks.md`) is the
 * same four fields L145-151 constructs.
 * @param {{ upgradeLevel: number, conventionalUpgradeFrom: string|null, upgradeFrom: Array<object>|null }|null} tool - the tool data being considered; `null` answers `null` (L136-139).
 * @param {object} player - the viewer: `player.items` is read by the default `containsId` scan.
 * @param {object} [options]
 * @param {Function} [options.containsId] - `(player, requireToolId) => boolean`; defaults to a scan
 *   of `player.items.items` comparing `qualifiedItemId` (stands in for the unported
 *   `Inventory.ContainsId`, Inventory.js header L9-13).
 * @returns {{ requireToolId: string|null, price: number, tradeItemId: string, tradeItemAmount: number }|null}
 */
export function getToolUpgradeData(tool, player, options = {}) {
  const { containsId = defaultContainsId } = options;

  if (tool == null) {
    return null; // L136-139
  }
  let upgradeFrom = tool.upgradeFrom ?? null; // L140: `tool.UpgradeFrom`
  if (tool.conventionalUpgradeFrom != null) {
    // L141-152: the conventional entry — `RequireToolId` from the tool data (L147), price and
    // material from the level tables (L148-149), amount 5 (L150).
    const conventional = [
      {
        requireToolId: tool.conventionalUpgradeFrom, // L147
        price: getToolUpgradeConventionalPrice(tool.upgradeLevel), // L148
        tradeItemId: getToolUpgradeConventionalTradeItem(tool.upgradeLevel), // L149
        tradeItemAmount: 5, // L150
      },
    ];
    if (upgradeFrom == null || upgradeFrom.length <= 0) {
      upgradeFrom = conventional; // L154-157
    } else {
      upgradeFrom = conventional.concat(upgradeFrom); // L160-161: `conventional.Concat(upgradeFrom)`
    }
  }
  if (upgradeFrom == null) {
    return null; // L165-168
  }
  for (const upgrade of upgradeFrom) {
    // L171, first half: `upgrade.Condition == null || GameStateQuery.CheckConditions(...)` —
    // GameStateQuery is unported and no ported entry carries a condition, so every entry passes.
    // L171, second half: `upgrade.RequireToolId == null || player.Items.ContainsId(...)` — the
    // scan below stands in for the unported id query.
    if (upgrade.requireToolId == null || containsId(player, upgrade.requireToolId)) {
      return upgrade; // L173
    }
  }
  return null; // L176
}

/**
 * The default `containsId`: a scan of `player.items.items` comparing `qualifiedItemId`. Stands in
 * for `Inventory.ContainsId` (Inventory.cs L136-297, unported — Inventory.js header L9-13 documents
 * that every id query is answerable by a scan of `items`).
 * @param {object} player - reads `player.items` (an `Inventory`).
 * @param {string} requireToolId
 * @returns {boolean}
 */
function defaultContainsId(player, requireToolId) {
  const items = player?.items;
  if (items == null || !Array.isArray(items.items)) {
    return false;
  }
  return items.items.some((item) => item != null && item.qualifiedItemId === requireToolId);
}
