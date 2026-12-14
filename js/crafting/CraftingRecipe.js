/**
 * CraftingRecipe — the recipe-data half of `StardewValley.CraftingRecipe.cs` (634 lines,
 * Stardew Valley 1.6.15 decompile). Line anchors below point into `CraftingRecipe.cs` unless
 * another file is named (`ArgUtility.cs` for the parsing helpers, `Farmer.cs` for the recipe
 * dictionaries this class reads through a duck-typed farmer).
 *
 * ## What was extracted
 * | source member                                   | lines         | ported as                                        |
 * | ----------------------------------------------- | ------------- | ------------------------------------------------ |
 * | the eight `const` index/category fields         | L16-37        | the exported `INDEX_*` / `WILD_SEED_SPECIAL_CATEGORY` constants |
 * | `craftingRecipes` / `cookingRecipes` (static)   | L49-52        | static `Map`s; `InitShared` (L72-76) unported — the host fills them |
 * | the instance fields                             | L40-70        | same names, lower camel case                     |
 * | the two constructors                            | L80-148       | one constructor; `isCookingRecipe = null` reproduces L81's lookup |
 * | `getIndexOfMenuView()`                          | L150-157      | {@link CraftingRecipe#getIndexOfMenuView}        |
 * | `doesFarmerHaveIngredientsInInventory`          | L159-180      | {@link CraftingRecipe#doesFarmerHaveIngredientsInInventory} (farmer is a parameter) |
 * | `TryParseLevelRequirement`                      | L221-262      | {@link CraftingRecipe.TryParseLevelRequirement}  |
 * | `isThereSpecialIngredientRule`                  | L264-271      | {@link CraftingRecipe.isThereSpecialIngredientRule} |
 * | `consumeIngredients`                            | L273-333      | {@link CraftingRecipe#consumeIngredients}        |
 * | `DoesFarmerHaveAdditionalIngredientsInInventory`| L335-356      | {@link CraftingRecipe.DoesFarmerHaveAdditionalIngredientsInInventory} |
 * | `ItemMatchesForCrafting`                        | L358-378      | {@link CraftingRecipe.ItemMatchesForCrafting}    |
 * | `ConsumeAdditionalIngredients`                  | L380-441      | {@link CraftingRecipe.ConsumeAdditionalIngredients} |
 * | `getCraftableCount(IList<Item>)`                | L456-492      | {@link CraftingRecipe#getCraftableCount}         |
 * | `getCraftCountText()`                           | L494-509      | {@link CraftingRecipe#getCraftCountText} (content keys, text host-owned) |
 * | `getNumberOfIngredients()`                      | L563-566      | {@link CraftingRecipe#getNumberOfIngredients}    |
 * | `getSpriteIndexFromRawIndex`                    | L568-591      | {@link CraftingRecipe#getSpriteIndexFromRawIndex} |
 * | `getNameFromIndex`                              | L593-625      | {@link CraftingRecipe#getNameFromIndex} (dash ids only) |
 *
 * ## Deliberately NOT ported
 * - **The menus.** `drawMenuView` (L182-188), `getDescriptionHeight` (L511-514) and
 *   `drawRecipeDescription` (L516-561) are `SpriteBatch` painting: stripped per the ignore list.
 *   The craft *action* itself lives in `StardewValley.Menus/CraftingPage.clickCraftingRecipe`
 *   (L433-502), which is menu code and is never ported — the host (`main.js`) models the
 *   ordering from it and cites it at each step.
 * - **`InitShared`** (L72-76): loads the raw dictionaries through `DataLoader`/`Game1.content`.
 *   The static `Map`s exist for the host to fill; nothing loads them here.
 * - **Everything reaching `ItemRegistry`**: `getItemData` (L192-200), `createItem` (L202-211)
 *   and `LogParseError` (L630-633) are stubs kept as the stubs they reduce to; the registry arm
 *   of `ItemMatchesForCrafting` (L372-376) is answered by the bare-id `(O)` qualification rule
 *   the source's registry applies to object ids, and the registry arm of `getNameFromIndex`
 *   (L619-624) is not answered at all. `TokenParser.ParseText` (L134) passes its argument
 *   through — no token strings exist in the demo.
 * - **`Game1.player`**: every read of it takes a duck-typed `farmer` parameter instead (the
 *   `ShippingBin.leftClicked(player)` precedent, ShippingBin.cs L182-196), and the constructor's
 *   `timesCrafted` seed (L136-139) reads an optional `player` argument. The Crab Pot profession
 *   override (L140-147, `Game1.player.professions.Contains(7)`) is skipped with a comment —
 *   professions are unported.
 * - **`Game1.content` text**: `getNameFromIndex`'s dash-id names (L600-614) and
 *   `getCraftCountText`'s two strings (L501, L506) are `LoadString` keys; the port returns the
 *   key and the host maps it to text (the `DROP_NAMES` precedent in `main.js`). The `"???"`
 *   default (L616) is a source literal and is ported as written.
 *
 * ## Dictionary shape
 * The source's `Dictionary<string, int>` / `List<string>` / `Dictionary<string, string>` are
 * `Map`s and arrays here. One deviation is pinned in `references/quirks.md`: the ingredient
 * loop's `recipeList.Add` (L125) **throws** on a duplicate key in C#, and the port's `Map.set`
 * overwrites instead.
 */

/**
 * `ArgUtility.SplitBySpace(string)` (ArgUtility.cs L16-19): split on single spaces, dropping
 * empty entries (`StringSplitOptions.RemoveEmptyEntries`), null-safe.
 * @param {string|null|undefined} value
 * @returns {string[]}
 */
function splitBySpace(value) {
  if (value == null) return []; // L18: `?? EmptyArray<string>()`
  return value.split(' ').filter((part) => part !== ''); // L18: `Split(' ', RemoveEmptyEntries)`
}

/**
 * `ArgUtility.Get(string[], int, string defaultValue = null, bool allowBlank = true)`
 * (ArgUtility.cs L289-300).
 * @param {string[]|null} array
 * @param {number} index
 * @param {string|null} [defaultValue=null]
 * @param {boolean} [allowBlank=true]
 * @returns {string|null}
 */
function get(array, index, defaultValue = null, allowBlank = true) {
  if (index >= 0 && index < (array?.length ?? 0)) {
    const value = array[index];
    if (allowBlank || (value != null && value.trim() !== '')) {
      return value; // L294-297: `allowBlank || !string.IsNullOrWhiteSpace(value)`
    }
  }
  return defaultValue; // L299
}

/** `ArgUtility.GetFieldLabel(int, string)` (ArgUtility.cs L776-783), for the error phrases. */
function getFieldLabel(index, name) {
  if (name != null) return `index ${index} (${name})`; // L780
  return `index ${index}`; // L782
}

/** `ArgUtility.GetMissingRequiredIndexError(string[], int, string)` (ArgUtility.cs L752-760). */
function getMissingRequiredIndexError(array, index, name) {
  if (array.length === 0) {
    return `required ${getFieldLabel(index, name)} not found (list is empty)`; // L756
  }
  if (array.length === 1) {
    return `required ${getFieldLabel(index, name)} not found (list has a single value at index 0)`; // L757
  }
  return `required ${getFieldLabel(index, name)} not found (list has indexes 0 through ${array.length - 1})`; // L758
}

/**
 * `ArgUtility.TryGet(string[], int, out string value, out string error, bool allowBlank = true,
 * string name = null)` (ArgUtility.cs L310-333), the two `out`s folded into one result object.
 * @param {string[]|null} array
 * @param {number} index
 * @param {object} [options]
 * @param {boolean} [options.allowBlank=true]
 * @param {string|null} [options.name=null]
 * @returns {{ ok: boolean, value: string|null, error: string|null }}
 */
function tryGet(array, index, { allowBlank = true, name = null } = {}) {
  if (array == null) {
    return { ok: false, value: null, error: 'argument list is null' }; // L312-317
  }
  if (index < 0 || index >= array.length) {
    return { ok: false, value: null, error: getMissingRequiredIndexError(array, index, name) }; // L318-323
  }
  const value = array[index]; // L324
  if (!allowBlank && (value == null || value.trim() === '')) {
    return { ok: false, value: null, error: `required ${getFieldLabel(index, name)} has a blank value` }; // L325-330
  }
  return { ok: true, value, error: null }; // L331-332
}

/**
 * `ArgUtility.TryGetOptional(string[], int, out string value, out string error, string
 * defaultValue = null, bool allowBlank = true, string name = null)` (ArgUtility.cs L344-361).
 * @param {string[]|null} array
 * @param {number} index
 * @param {object} [options]
 * @param {string|null} [options.defaultValue=null]
 * @param {boolean} [options.allowBlank=true]
 * @param {string|null} [options.name=null]
 * @returns {{ ok: boolean, value: string|null, error: string|null }}
 */
function tryGetOptional(array, index, { defaultValue = null, allowBlank = true, name = null } = {}) {
  if (
    array == null ||
    index < 0 ||
    index >= array.length ||
    (!allowBlank && array[index] === '') // L346: `array[index] == string.Empty` — the blank test here is exact, not whitespace
  ) {
    return { ok: true, value: defaultValue, error: null }; // L346-351: "not found" is the *success* path
  }
  const value = array[index]; // L352
  if (!allowBlank && (value == null || value.trim() === '')) {
    return { ok: false, value: defaultValue, error: `optional ${getFieldLabel(index, name)} can't have a blank value` }; // L353-358
  }
  return { ok: true, value, error: null }; // L359-360
}

/** `bool.TryParse`'s acceptance: only `true`/`false`, case-insensitive (ArgUtility.cs L367). */
function parseBool(value) {
  if (value == null) return null;
  const lowered = value.trim().toLowerCase();
  if (lowered === 'true') return true;
  if (lowered === 'false') return false;
  return null;
}

/**
 * `ArgUtility.GetBool(string[], int, bool defaultValue = false)` (ArgUtility.cs L365-372).
 * @param {string[]|null} array
 * @param {number} index
 * @param {boolean} [defaultValue=false]
 * @returns {boolean}
 */
function getBool(array, index, defaultValue = false) {
  const parsed = parseBool(get(array, index)); // L367: `bool.TryParse(Get(array, index), ...)`
  return parsed ?? defaultValue; // L368-371
}

/** `int.TryParse`'s acceptance: optional sign, digits only, surrounding whitespace allowed (ArgUtility.cs L569). */
function parseInt(value) {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * `ArgUtility.GetInt(string[], int, int defaultValue = 0)` (ArgUtility.cs L567-574).
 * @param {string[]|null} array
 * @param {number} index
 * @param {number} [defaultValue=0]
 * @returns {number}
 */
function getInt(array, index, defaultValue = 0) {
  const parsed = parseInt(get(array, index)); // L569
  return parsed ?? defaultValue; // L570-573
}

/** `ArgUtility.GetValueParseError(string[], int, string, bool, string)` (ArgUtility.cs L768-771). */
function getValueParseError(array, index, name, required, typeSummary) {
  return `${required ? 'required' : 'optional'} ${getFieldLabel(index, name)} has value '${array[index]}', which can't be parsed as ${typeSummary}`; // L770
}

/**
 * `ArgUtility.TryGetInt(string[], int, out int value, out string error, string name = null)`
 * (ArgUtility.cs L578-593).
 * @param {string[]|null} array
 * @param {number} index
 * @param {object} [options]
 * @param {string|null} [options.name=null]
 * @returns {{ ok: boolean, value: number, error: string|null }}
 */
function tryGetInt(array, index, { name = null } = {}) {
  const found = tryGet(array, index, { allowBlank: false, name }); // L580
  if (!found.ok) {
    return { ok: false, value: 0, error: found.error }; // L581-584
  }
  const parsed = parseInt(found.value); // L585
  if (parsed == null) {
    return { ok: false, value: 0, error: getValueParseError(array, index, name, true, 'an integer') }; // L585-590
  }
  return { ok: true, value: parsed, error: null }; // L591-592
}

/**
 * `StardewValley.CraftingRecipe` (CraftingRecipe.cs L14), the recipe-data class.
 *
 * The craft *action* (`CraftingPage.clickCraftingRecipe`, CraftingPage.cs L433-502) is menu code
 * and is not ported; the host models its ordering and cites it at each step in `main.js`.
 */
export class CraftingRecipe {
  /**
   * `craftingRecipes` (L49) / `cookingRecipes` (L52): the cached raw data, keyed by recipe name.
   * `InitShared()` (L72-76) loads them through `DataLoader`/`Game1.content` and is **not ported** —
   * the host fills these `Map`s (the demo fills `craftingRecipes` in `main.js`).
   * @type {Map<string, string>}
   */
  static craftingRecipes = new Map();

  /** @type {Map<string, string>} the cooking half of the pair, same rule. */
  static cookingRecipes = new Map();

  constructor(name, isCookingRecipe = null, player = null) {
    /**
     * `isCookingRecipe` (L64, L90). The single-argument constructor (L80-83) delegates with
     * `cookingRecipes.ContainsKey(name)` (L81); `null` here reproduces that lookup, and an
     * explicit boolean reproduces the two-argument constructor (L88-90).
     * @type {boolean}
     */
    this.isCookingRecipe = isCookingRecipe ?? CraftingRecipe.cookingRecipes.has(name); // L81

    /** The recipe key in `Data/CookingRecipes` or `Data/CraftingRecipes` (L40, L91). @type {string} */
    this.name = name;

    let info; // L92
    if (this.isCookingRecipe && CraftingRecipe.cookingRecipes.has(name)) {
      info = CraftingRecipe.cookingRecipes.get(name); // L93-96
    } else if (CraftingRecipe.craftingRecipes.has(name)) {
      info = CraftingRecipe.craftingRecipes.get(name); // L97-100
    } else {
      this.name = (name = 'Torch'); // L103: the fallback is itself re-read from the crafting table
      info = CraftingRecipe.craftingRecipes.get(name); // L104 — a missing "Torch" entry leaves `info` undefined and the split below throws, the port's NullReferenceException
    }

    const fields = info.split('/'); // L106

    // L107-111: the ingredient list, required and non-blank. `LogParseError` (L630-633) writes to
    // `Game1.log`, which is unported — the stub below keeps the call site as the no-op it reduces to.
    const ingredientsFound = tryGet(fields, 0, { allowBlank: false, name: 'rawIngredients' });
    let rawIngredients = ingredientsFound.ok ? ingredientsFound.value : ''; // L107-109
    if (!ingredientsFound.ok) this.logParseError(info, ingredientsFound.error); // L110

    // L112-116: the output list, same treatment.
    const outputFound = tryGet(fields, 2, { allowBlank: false, name: 'rawOutputItems' });
    let rawOutputItems = outputFound.ok ? outputFound.value : ''; // L112-114
    if (!outputFound.ok) this.logParseError(info, outputFound.error); // L115

    // L117-120: the optional translated display name — index 4 for cooking, 5 for crafting
    // (`INDEX_COOKING_DISPLAY_NAME` / `INDEX_CRAFTING_DISPLAY_NAME`, L28/L37).
    const displayNameFound = tryGetOptional(fields, this.isCookingRecipe ? 4 : 5, {
      defaultValue: null,
      allowBlank: true,
      name: 'tokenizableDisplayName',
    });
    const tokenizableDisplayName = displayNameFound.value; // the `out` is set on every path (L348, L352, L355)
    if (!displayNameFound.ok) this.logParseError(info, displayNameFound.error); // L118-119

    /**
     * `bigCraftable` (L61, L121): whether the recipe produces a big-craftable instead of an object.
     * `INDEX_CRAFTING_BIG_CRAFTABLE` is 3 (L31); cooking recipes never set it (the `!isCookingRecipe`
     * gate, L121).
     * @type {boolean}
     */
    this.bigCraftable = !this.isCookingRecipe && getBool(fields, 3); // L121

    /**
     * `recipeList` (L55): ingredients indexed by unqualified item id or category number.
     * The source's `Dictionary.Add` (L125) throws on a duplicate key; `Map.set` overwrites —
     * pinned in `references/quirks.md`.
     * @type {Map<string, number>}
     */
    this.recipeList = new Map();
    const ingredients = splitBySpace(rawIngredients); // L122
    for (let i = 0; i < ingredients.length; i += 2) {
      // L123-126: pairs of (id, count); a lone trailing id takes `GetInt(..., 1)`'s default.
      this.recipeList.set(ingredients[i], getInt(ingredients, i + 1, 1)); // L125
    }

    /**
     * `itemToProduce` (L58): the unqualified ids this recipe can produce. Multiple outputs pick
     * one at random per craft in the source (L57) — the random pick lives in the unported
     * `getItemData`, so the demo always takes the first.
     * @type {string[]}
     */
    this.itemToProduce = [];
    /**
     * `numberProducedPerCraft` (L70): written inside the output loop (L131), so with several
     * pairs the **last** pair's count wins — pinned in `references/quirks.md`.
     * @type {number}
     */
    this.numberProducedPerCraft = 0;
    const outputItems = splitBySpace(rawOutputItems); // L127
    for (let j = 0; j < outputItems.length; j += 2) {
      this.itemToProduce.push(outputItems[j]); // L130
      this.numberProducedPerCraft = getInt(outputItems, j + 1, 1); // L131: last write wins
    }

    // L133-135: `GetItemData(useFirst: true)` reaches `ItemRegistry` and is a stub (below), so
    // `itemData` is null here and the display name falls to the tokenizable text (or the raw
    // output string) and the description to the source's `?? ""` default. `TokenParser.ParseText`
    // (L134) passes its argument through — no token strings exist in the demo.
    const itemData = this.getItemData(true); // L133 (stub → null)
    /** The translated display name (L43, L134). @type {string} */
    this.displayName =
      tokenizableDisplayName != null && tokenizableDisplayName.trim() !== ''
        ? tokenizableDisplayName // L134: the `IsNullOrWhiteSpace` test, TokenParser stripped
        : itemData?.displayName ?? rawOutputItems; // L134: registry arm unreachable; raw fallback kept
    /** The description (L46, L135). @type {string} */
    this.description = itemData?.description ?? ''; // L135

    /**
     * `timesCrafted` (L67, L136-139): seeded from the farmer's own `craftingRecipes` count.
     * `Game1.player` is unported, so the host may pass its farmer; without one the source's
     * not-found default (L138) applies.
     * @type {number}
     */
    this.timesCrafted = player?.craftingRecipes?.get(name) ?? 0; // L136-139

    // L140-147: the Crab Pot profession override (`Game1.player.professions.Contains(7)`) is
    // skipped — professions are unported, and no demo recipe is named "Crab Pot".
  }

  /**
   * `LogParseError(string, string)` (L630-633): writes `Game1.log.Error`. `Game1.log` is unported,
   * so this is the empty stub the call reduces to — kept so the constructor's call sites read
   * like the source.
   * @param {string} rawData
   * @param {string} message
   */
  logParseError(rawData, message) {
    // L632: `Game1.log.Error($"Failed parsing raw recipe data '{rawData}' ...")` — stripped.
  }

  /**
   * `getIndexOfMenuView()` (L150-157): the first produced id, or `"-1"` when the recipe produces
   * nothing (the menu's "no output" sentinel).
   * @returns {string}
   */
  getIndexOfMenuView() {
    if (this.itemToProduce.length <= 0) {
      return '-1'; // L152-155
    }
    return this.itemToProduce[0]; // L156
  }

  /**
   * `doesFarmerHaveIngredientsInInventory(IList<Item> extraToCheck = null)` (L159-180). The
   * source reads `Game1.player` (L164, L171); the farmer is a duck-typed parameter here — the
   * `ShippingBin.leftClicked(player)` precedent — and must expose `getItemCount` /
   * `getItemCountInList` (ported in `Farmer.js`).
   * @param {object} farmer the farmer whose `items` are checked
   * @param {object[]|null} [extraToCheck=null] an extra item list (a chest's contents, in the source's use)
   * @returns {boolean}
   */
  doesFarmerHaveIngredientsInInventory(farmer, extraToCheck = null) {
    for (const [key, value] of this.recipeList) {
      // L161-163
      let requiredCount = value;
      requiredCount -= farmer.getItemCount(key); // L164
      if (requiredCount <= 0) {
        continue; // L165-168
      }
      if (extraToCheck != null) {
        requiredCount -= farmer.getItemCountInList(extraToCheck, key); // L171
        if (requiredCount <= 0) {
          continue; // L172-175
        }
      }
      return false; // L177
    }
    return true; // L179
  }

  /**
   * `GetItemData(bool useFirst = false)` (L192-200) — **stub**. The source picks an id
   * (`itemToProduce.FirstOrDefault()` or `Game1.random.ChooseFrom`, L194), re-qualifies it to
   * `"(BC)"` for big-craftables (`ItemRegistry.ManuallyQualifyItemId`, L197) and looks it up in
   * `ItemRegistry.GetDataOrErrorItem` (L199). All three reach unported systems (`Game1.random`,
   * `ItemRegistry`), so the port answers `null` and the host decides what to create — the
   * `grantDrop` construction precedent in `main.js`.
   * @param {boolean} [useFirst=false]
   * @returns {null}
   */
  getItemData(useFirst = false) {
    // L194-199: unported (see the class comment). `useFirst` is kept as the documented parameter.
    return null;
  }

  /**
   * `createItem()` (L202-211) — **stub**. The source calls
   * `ItemRegistry.Create(GetItemData().QualifiedItemId, numberProducedPerCraft)` (L204) and tags
   * cooking outputs with the `"QI_COOKING"` special-order rule (L205-209, `Game1.player.team`
   * unported). The host constructs the item itself from `itemToProduce` / `numberProducedPerCraft`
   * and cites CraftingPage.cs L436 at the call site.
   * @returns {null}
   */
  createItem() {
    // L204-210: unported (see the class comment).
    return null;
  }

  /**
   * `TryParseLevelRequirement(string id, string rawData, bool isCooking, out int skillNumber,
   * out int minLevel, bool logErrors = true)` (L221-262): parses the unlock-conditions field
   * (`INDEX_COOKING_UNLOCK_CONDITIONS` = 3, `INDEX_CRAFTING_UNLOCK_CONDITIONS` = 4, L25/L34) for
   * a skill gate. The two `out`s fold into the result object; `Game1.log` warnings (L238, L242,
   * L258-261) are stripped with the rest of `Game1.log`.
   *
   * The condition string is `"<verb> <skill> <level>"` for the `"s"` verb (skill by name) or
   * `"<skill> <level>"` for the six skill-name verbs (L246-253, which fall through to the same
   * body with `argIndex = 0`). A parsed skill number above -1 is the only success.
   *
   * @param {string} id the recipe key, for the (stripped) warning text
   * @param {string|null|undefined} rawData the raw recipe entry
   * @param {boolean} isCooking whether the conditions field sits at index 3 instead of 4
   * @param {object} [options]
   * @param {boolean} [options.logErrors=true] kept for signature parity; `Game1.log` is unported
   * @returns {{ parsed: boolean, skillNumber: number, minLevel: number }}
   */
  static tryParseLevelRequirement(id, rawData, isCooking, { logErrors = true } = {}) {
    const conditionIndex = isCooking ? 3 : 4; // L223
    const conditions = get(rawData?.split('/'), conditionIndex); // L224: `ArgUtility.Get(rawData?.Split('/'), conditionIndex)`
    const parts = conditions?.split(' '); // L225
    let argIndex = 1; // L226
    const verb = get(parts, 0)?.toLowerCase(); // L227
    let skillNumber = -1; // L255 (the failure default; the success paths overwrite it)
    let minLevel = -1; // L256
    let parsed = false;

    if (verb === 's' || verb === 'farming' || verb === 'fishing' || verb === 'combat' || verb === 'mining' || verb === 'foraging' || verb === 'luck') {
      // L229-254: the `"s"` case, plus the six skill-name cases that set `argIndex = 0` (L252)
      // and `goto case "s"` (L253) — one body, two entry indices.
      if (verb !== 's') argIndex = 0; // L252
      const skillIdFound = tryGet(parts, argIndex, { allowBlank: true, name: 'skillId' }); // L231
      const levelFound = tryGetInt(parts, argIndex + 1, { name: 'minLevel' }); // L231
      if (skillIdFound.ok && levelFound.ok) {
        skillNumber = skillNumberFromName(skillIdFound.value); // L233: `Farmer.getSkillNumberFromName`
        if (skillNumber > -1) {
          minLevel = levelFound.value; // L231's `out minLevel` only survives on this path
          parsed = true; // L234-237
        }
        // L238: `LogFormatWarning("no skill found matching ID ...")` — stripped with `Game1.log`.
      }
      // L240-243: `LogFormatWarning(error)` — stripped with `Game1.log`.
    }

    if (!parsed) {
      skillNumber = -1; // L255
      minLevel = -1; // L256
    }
    return { parsed, skillNumber, minLevel };
  }

  /**
   * `isThereSpecialIngredientRule(Item potentialIngredient, string requiredIngredient)`
   * (L264-271): the `-777` wildcard — any of the four seasonal wild seeds satisfies a `-777`
   * ingredient slot.
   * @param {object|null} potentialIngredient
   * @param {string} requiredIngredient
   * @returns {boolean}
   */
  static isThereSpecialIngredientRule(potentialIngredient, requiredIngredient) {
    if (
      requiredIngredient === String(WILD_SEED_SPECIAL_CATEGORY) && // L266: `(-777).ToString()`
      (potentialIngredient?.qualifiedItemId === '(O)495' ||
        potentialIngredient?.qualifiedItemId === '(O)496' ||
        potentialIngredient?.qualifiedItemId === '(O)497' ||
        potentialIngredient?.qualifiedItemId === '(O)498') // L266: the four wild-seed ids
    ) {
      return true; // L268
    }
    return false; // L270
  }

  /**
   * `consumeIngredients(List<IInventory> additionalMaterials)` (L273-333): take the ingredients
   * out of the farmer's backpack, then (only for what the backpack lacked) out of the extra
   * inventories. `Game1.player` is the duck-typed `farmer` parameter.
   *
   * Source quirks pinned here, all catalogued in `references/quirks.md`:
   *  - the backpack loop's `toRemove = required_count` (L284) is **not** `Math.Min`-clamped to the
   *    stack (unlike L310, L392 and L417). For any stack of 1 or more the two forms agree —
   *    `consumeStack` (Item.cs L658-670) already answers `null` for any `amount >= Stack` — so the
   *    missing clamp is only observable when the matched item's stack reads as **0** (the port's
   *    `stack` getter floors negatives at 0, Item.js L101-103): the unclamped form hands
   *    `consumeStack` a positive amount, which answers `null` and clears the slot without consuming
   *    anything, while the clamped form would hand `0`, and `consumeStack(0)` is a no-op that keeps
   *    the slot and the requirement (Item.cs L660-663);
   *  - a negative `required_count` (malformed recipe data) hands `consumeStack` a negative amount,
   *    and `Stack -= amount` with a negative amount **inflates** the stack (Item.cs L668) — both
   *    forms do this identically, since `Math.Min(negative, stack)` is the negative itself;
   *  - `consumeStack` answers `null` only at exhaustion (Item.cs L658-670), and the slot is
   *    replaced with that `null` (L286) — the backpack is never swept here, only the additional
   *    inventories are (L323-326).
   *
   * @param {object} farmer the farmer whose `items` are consumed
   * @param {object[]|null} additionalMaterials extra inventories (chests, in the source's use)
   */
  consumeIngredients(farmer, additionalMaterials = null) {
    for (const [itemId, value] of this.recipeList) {
      // L275-278
      let requiredCount = value;
      let foundInBackpack = false; // L279
      for (let i = farmer.items.count - 1; i >= 0; i--) {
        // L280: the backpack walk is **backwards**, unlike `getItemCountInList`'s forward walk
        if (CraftingRecipe.ItemMatchesForCrafting(farmer.items.items[i], itemId)) {
          // L282
          const toRemove = requiredCount; // L284: NOT `Math.Min`-clamped — see the method comment
          requiredCount -= farmer.items.items[i].stack; // L285
          farmer.items.items[i] = farmer.items.items[i].consumeStack(toRemove); // L286: `null` at exhaustion
          if (requiredCount <= 0) {
            foundInBackpack = true; // L287-291
            break;
          }
        }
      }
      if (additionalMaterials == null || foundInBackpack) {
        continue; // L294-297
      }
      for (let c = 0; c < additionalMaterials.length; c++) {
        const items = additionalMaterials[c]; // L300
        if (items == null) {
          continue; // L301-304
        }
        let removedItem = false; // L305
        for (let i2 = items.count - 1; i2 >= 0; i2--) {
          // L306: backwards, like the backpack walk
          if (CraftingRecipe.ItemMatchesForCrafting(items.items[i2], itemId)) {
            const removedCount = Math.min(requiredCount, items.items[i2].stack); // L310: clamped here, unlike L284
            requiredCount -= removedCount; // L311
            items.items[i2] = items.items[i2].consumeStack(removedCount); // L312
            if (items.items[i2] == null) {
              removedItem = true; // L313-316
            }
            if (requiredCount <= 0) {
              break; // L317-320
            }
          }
        }
        if (removedItem) {
          items.removeEmptySlots(); // L323-326: the additional inventories are swept, the backpack is not
        }
        if (requiredCount <= 0) {
          break; // L327-330
        }
      }
    }
  }

  /**
   * `DoesFarmerHaveAdditionalIngredientsInInventory(List<KeyValuePair<string, int>>
   * additional_recipe_items, IList<Item> extraToCheck = null)` (L335-356): the same check as
   * {@link CraftingRecipe#doesFarmerHaveIngredientsInInventory} over a supplied pair list instead
   * of `recipeList` (the source's callers pass cooking's bonus-ingredient lists).
   * @param {object} farmer
   * @param {Array<[string, number]>} additionalRecipeItems the pairs to check
   * @param {object[]|null} [extraToCheck=null]
   * @returns {boolean}
   */
  static DoesFarmerHaveAdditionalIngredientsInInventory(farmer, additionalRecipeItems, extraToCheck = null) {
    for (const [key, value] of additionalRecipeItems) {
      // L337-339
      let requiredCount = value;
      requiredCount -= farmer.getItemCount(key); // L340
      if (requiredCount <= 0) {
        continue; // L341-344
      }
      if (extraToCheck != null) {
        requiredCount -= farmer.getItemCountInList(extraToCheck, key); // L347
        if (requiredCount <= 0) {
          continue; // L348-351
        }
      }
      return false; // L353
    }
    return true; // L355
  }

  /**
   * `ItemMatchesForCrafting(Item item, string item_id)` (L358-378): the ingredient match.
   *
   * The registry arm (L372-376) asks `ItemRegistry.GetDataOrErrorItem(item_id)` for its
   * `QualifiedItemId` and compares — for an object id the registry qualifies a bare id as
   * `"(O)" + id` (the same rule `getCraftableCount` applies at L464-467), so the port compares
   * `item.qualifiedItemId` against the qualified form directly. A host with a real registry
   * lookup can substitute its own; the category and `-777` arms are ported as written.
   *
   * @param {object|null} item
   * @param {string} itemId
   * @returns {boolean}
   */
  static ItemMatchesForCrafting(item, itemId) {
    if (item == null) {
      return false; // L360-363
    }
    if (String(item.category) === itemId) {
      return true; // L364-367: the category-number arm
    }
    if (CraftingRecipe.isThereSpecialIngredientRule(item, itemId)) {
      return true; // L368-371
    }
    // L372-376: the registry arm, answered by the bare-id `(O)` rule (see the method comment).
    const qualified = !itemId.startsWith('(') && !itemId.startsWith('-') ? `(O)${itemId}` : itemId;
    return item.qualifiedItemId === qualified;
  }

  /**
   * `ConsumeAdditionalIngredients(List<KeyValuePair<string, int>> additionalRecipeItems,
   * List<IInventory> additionalMaterials)` (L380-441): the static sibling of
   * {@link CraftingRecipe#consumeIngredients} over a supplied pair list. Unlike the instance
   * method's backpack loop (L284), **both** backpack and container loops clamp with `Math.Min`
   * (L392, L417) — pinned in `references/quirks.md` as the contrast that marks L284's missing
   * clamp as the odd one out.
   * @param {object} farmer
   * @param {Array<[string, number]>} additionalRecipeItems
   * @param {object[]|null} additionalMaterials
   */
  static ConsumeAdditionalIngredients(farmer, additionalRecipeItems, additionalMaterials) {
    for (let j = additionalRecipeItems.length - 1; j >= 0; j--) {
      // L382: the pair list is walked **backwards** (the instance method's `foreach` at L275 is not)
      const [itemId, value] = additionalRecipeItems[j]; // L384-385
      let requiredCount = value;
      let foundInBackpack = false; // L386
      for (let i = farmer.items.count - 1; i >= 0; i--) {
        const item = farmer.items.items[i]; // L389
        if (CraftingRecipe.ItemMatchesForCrafting(item, itemId)) {
          const toRemove = Math.min(requiredCount, item.stack); // L392: clamped, unlike consumeIngredients L284
          requiredCount -= toRemove; // L393
          farmer.items.items[i] = item.consumeStack(toRemove); // L394
          if (requiredCount <= 0) {
            foundInBackpack = true; // L395-399
            break;
          }
        }
      }
      if (additionalMaterials != null && !foundInBackpack) {
        // L402: note the inverted guard vs. the instance method's `continue` (L294) — same effect
        for (let c = 0; c < additionalMaterials.length; c++) {
          const items = additionalMaterials[c]; // L406
          if (items == null) {
            continue; // L407-410
          }
          let removedItem = false; // L411
          for (let i2 = items.count - 1; i2 >= 0; i2--) {
            const item2 = items.items[i2]; // L414
            if (CraftingRecipe.ItemMatchesForCrafting(item2, itemId)) {
              const toRemove2 = Math.min(requiredCount, item2.stack); // L417
              requiredCount -= toRemove2; // L418
              items.items[i2] = item2.consumeStack(toRemove2); // L419
              if (items.items[i2] == null) {
                removedItem = true; // L420-423
              }
              if (requiredCount <= 0) {
                break; // L424-427
              }
            }
          }
          if (removedItem) {
            items.removeEmptySlots(); // L430-433
          }
          if (requiredCount <= 0) {
            break; // L434-437
          }
        }
      }
    }
  }

  /**
   * `getCraftableCount(IList<Item> additional_materials)` (L456-492) and its
   * `getCraftableCount(IList<Chest> additional_material_chests)` overload (L443-454): how many
   * crafts the farmer (plus optional extra materials) could make — the smallest ingredient budget
   * divided by its requirement, integer division (L485).
   *
   * The chest overload flattens the chests' item lists into one `List<Item>` (L445-452) and
   * delegates; the port dispatches the two C# overloads on shape — the `addItemToInventory`
   * precedent (Farmer.js L706-710): an array whose entries carry an `items` inventory is chests,
   * anything else (an item array, `null`) is the item-list form. An empty array takes the same
   * path either way — the source's flattening produces an empty list too (L445-452).
   *
   * Pinned quirks (all catalogued in `references/quirks.md`):
   *  - only `is Object` items count (L470, L479) — a bare `Item` never contributes. The port
   *    answers the type test nominally: `Object` and `StackItem` count (the demo's `StackItem`
   *    stands in for the plain stackables the game models as `Object` subclasses — the decompile
   *    has no `StackItem` class), the base `Item` does not;
   *  - the walk is **backwards** (L468) though order cannot matter to a sum;
   *  - an empty `recipeList` answers **-1** (L458), not 0 — the "unknown" sentinel;
   *  - bare ids take the `(O)` prefix rule (L464-467) before any comparison.
   *
   * @param {object} farmer
   * @param {object[]|null} additionalMaterials extra items, or a list of chests (entries with an
   *   `items` inventory) to flatten — the L443-454 overload
   * @returns {number}
   */
  getCraftableCount(farmer, additionalMaterials = null) {
    let materials = additionalMaterials;
    if (Array.isArray(materials) && materials.some((chest) => chest != null && chest.items != null)) {
      // L445-452: the chest overload — flatten the chests' items into one list; a null chest
      // would throw in the source (L450 dereferences it), so the port skips nulls instead
      const chests = materials;
      materials = []; // L445: `new List<Item>()`
      for (let c = 0; c < chests.length; c++) {
        // L448-451: `AddRange(additional_material_chests[c].Items)`
        if (chests[c] != null) {
          for (const item of chests[c].items.items) {
            materials.push(item);
          }
        }
      }
    }
    let craftableCount = -1; // L458
    for (const [rawItemId, value] of this.recipeList) {
      // L459-463
      let ingredientCount = 0;
      let itemId = rawItemId;
      if (!itemId.startsWith('(') && !itemId.startsWith('-')) {
        itemId = `(O)${itemId}`; // L464-467: the bare-id qualification rule
      }
      for (let i = farmer.items.count - 1; i >= 0; i--) {
        const item = farmer.items.items[i]; // L468-470: backwards walk, `is Object` gate
        if (isPortableObject(item) && (item.qualifiedItemId === itemId || String(item.category) === itemId || CraftingRecipe.isThereSpecialIngredientRule(item, itemId))) {
          ingredientCount += item.stack; // L472
        }
      }
      if (materials != null) {
        for (let c = 0; c < materials.length; c++) {
          const item = materials[c]; // L477-479
          if (isPortableObject(item) && (item.qualifiedItemId === itemId || String(item.category) === itemId || CraftingRecipe.isThereSpecialIngredientRule(item, itemId))) {
            ingredientCount += item.stack; // L481
          }
        }
      }
      const currentCraftableCount = Math.floor(ingredientCount / value); // L485: integer division
      if (currentCraftableCount < craftableCount || craftableCount === -1) {
        craftableCount = currentCraftableCount; // L486-489: the first ingredient always seeds it
      }
    }
    return craftableCount; // L491
  }

  /**
   * `getCraftCountText()` (L494-509): the "crafted N times" line. The dictionary reads are the
   * ported logic; the two `Game1.content.LoadString` results (L501, L506) are content text, so
   * the port returns the **key** the source would load and the host maps it (the `DROP_NAMES`
   * precedent). `null` when neither count is positive — the source's fall-through (L508).
   * @param {object} farmer the farmer whose `craftingRecipes` / `recipesCooked` are read
   * @returns {string|null} a content key, or `null`
   */
  getCraftCountText(farmer) {
    if (this.isCookingRecipe) {
      const timesCooked = farmer.recipesCooked?.get(this.getIndexOfMenuView()) ?? 0; // L499
      if (timesCooked > 0) {
        return 'Strings\\UI:Collections_Description_RecipesCooked'; // L501: the LoadString key
      }
    } else {
      const timesCrafted = farmer.craftingRecipes?.get(this.name) ?? 0; // L504
      if (timesCrafted > 0) {
        return 'Strings\\UI:Crafting_NumberCrafted'; // L506: the LoadString key
      }
    }
    return null; // L508
  }

  /**
   * `getNumberOfIngredients()` (L563-566).
   * @returns {number}
   */
  getNumberOfIngredients() {
    return this.recipeList.size; // L565: `recipeList.Count`
  }

  /**
   * `getSpriteIndexFromRawIndex(string item_id)` (L568-591): maps the source's negative category
   * ids to the object ids that stand in for them in the menu (wood/stone/coal/copper/iron/gold
   * bars → their ore/ingot sprites), with `-777` → the first wild seed. Everything else passes
   * through unchanged (L589).
   * @param {string} itemId
   * @returns {string}
   */
  getSpriteIndexFromRawIndex(itemId) {
    switch (itemId) {
      case '-1':
        return '(O)20'; // L572-573: wood
      case '-2':
        return '(O)80'; // L574-575: stone
      case '-3':
        return '(O)24'; // L576-577: coal
      case '-4':
        return '(O)145'; // L578-579: copper bar
      case '-5':
        return '(O)176'; // L580-581: iron bar
      case '-6':
        return '(O)184'; // L582-583: gold bar
      default:
        if (itemId === String(WILD_SEED_SPECIAL_CATEGORY)) {
          return '(O)495'; // L585-588
        }
        return itemId; // L589
    }
  }

  /**
   * `getNameFromIndex(string item_id)` (L593-625): the display name for an ingredient id. The
   * dash-id names are `Game1.content.LoadString` results (L600-614), so the port returns the
   * **key** and the host maps it; the unknown-dash default `"???"` (L616) is a source literal and
   * is ported as written. The registry arm (L619-624) is not answered — `ItemRegistry` is
   * unported, and the host supplies object names (the `DROP_NAMES` precedent).
   * @param {string|null} itemId
   * @returns {string|null} a content key, `"???"`, or `null` for the registry arm
   */
  getNameFromIndex(itemId) {
    if (itemId != null && itemId.startsWith('-')) {
      switch (itemId) {
        case '-1':
          return 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.568'; // L599-600
        case '-2':
          return 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.569'; // L601-602
        case '-3':
          return 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.570'; // L603-604
        case '-4':
          return 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.571'; // L605-606
        case '-5':
          return 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.572'; // L607-608
        case '-6':
          return 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.573'; // L609-610
        default:
          if (itemId === String(WILD_SEED_SPECIAL_CATEGORY)) {
            return 'Strings\\StringsFromCSFiles:CraftingRecipe.cs.574'; // L612-615
          }
          return '???'; // L616: the source literal
      }
    }
    // L619-624: `ItemRegistry.GetDataOrErrorItem(item_id).DisplayName` — unported, answered `null`.
    return null;
  }
}

/**
 * `CraftingRecipe.wild_seed_special_category` (L16): the `-777` ingredient slot that any of the
 * four seasonal wild seeds satisfies.
 */
export const WILD_SEED_SPECIAL_CATEGORY = -777;

/** `INDEX_INGREDIENTS` (L19): the ingredient-list field index. */
export const INDEX_INGREDIENTS = 0;

/** `INDEX_OUTPUT` (L22): the produced-items field index. */
export const INDEX_OUTPUT = 2;

/** `INDEX_COOKING_UNLOCK_CONDITIONS` (L25). */
export const INDEX_COOKING_UNLOCK_CONDITIONS = 3;

/** `INDEX_COOKING_DISPLAY_NAME` (L28). */
export const INDEX_COOKING_DISPLAY_NAME = 4;

/** `INDEX_CRAFTING_BIG_CRAFTABLE` (L31). */
export const INDEX_CRAFTING_BIG_CRAFTABLE = 3;

/** `INDEX_CRAFTING_UNLOCK_CONDITIONS` (L34). */
export const INDEX_CRAFTING_UNLOCK_CONDITIONS = 4;

/** `INDEX_CRAFTING_DISPLAY_NAME` (L37). */
export const INDEX_CRAFTING_DISPLAY_NAME = 5;

/**
 * `Farmer.getSkillNumberFromName(string)` (Farmer.cs L7205-7217), ported here because
 * `TryParseLevelRequirement` (L233) is its only reader in this class. The six names and their
 * numbers are the source's; anything else is -1 (L7215).
 * @param {string} name
 * @returns {number}
 */
function skillNumberFromName(name) {
  switch (name.toLowerCase()) {
    case 'farming':
      return 0; // L7209
    case 'mining':
      return 3; // L7210
    case 'fishing':
      return 1; // L7211
    case 'foraging':
      return 2; // L7212
    case 'luck':
      return 5; // L7213
    case 'combat':
      return 4; // L7214
    default:
      return -1; // L7215
  }
}

/**
 * The `is Object` type test (L470, L479), answered nominally per the `Object.js` L61-65 /
 * `HoeDirt.js` L121-125 pattern: the ported `Object` and `StackItem` count, the base `Item`
 * and any other class do not. The decompile has no `StackItem` class — the port's `StackItem`
 * (Item.js L281, extends `Item`) is the demo's stand-in for the plain stackable items the game
 * models as `Object` subclasses, so it stands in for `is Object` here as well. The `itemType` tag
 * (the Item.js getter) is the identity, full stop: the tool-side `isKindOf` helpers may fall back
 * to the constructor name because no tool type is called `'Object'`, but here every plain object
 * literal answers `'Object'` from `constructor.name`, so a fallback would count untagged
 * stand-ins — a host or test that means `Object` declares the tag.
 * @param {object|null|undefined} item
 * @returns {boolean}
 */
function isPortableObject(item) {
  if (item == null) return false;
  return item.itemType === 'Object' || item.itemType === 'StackItem';
}

export default CraftingRecipe;