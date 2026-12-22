/**
 * painters.js — the demo's placeholder art.
 *
 * Anything painted by a location or by an entity is in SIM pixels: `GameLocation.draw` puts the
 * viewport translate on the context once, for the whole scene, so none of these subtract a camera.
 * Each painter opens with a SIM -> ART wrapper — translate to its anchor in sim px, scale up by
 * `PIXEL_ZOOM` — so the 16-px art below is unchanged (Phase 11.0).
 *
 * @module render/painters
 */
import {
  SIM_TILE, ART_TILE, PIXEL_ZOOM, PLAYER_ART_HEIGHT, TOOLS, COLORS, TILE_TYPE,
} from '../constants.js';
import { clamp01 } from '../../../engine/math.js';
import { FACING } from '../../../js/characters/Character.js';
import { BOULDER_INDEX } from '../../../js/terrain/ResourceClump.js';
import { Crop } from '../../../js/crops/Crop.js';
import { LEAFY_TREE, PINE_TREE, BUSH_STAGE, TREE_STAGE } from '../../../js/terrain/Tree.js';
import { FACING_VECTOR } from '../world/Player.js';
// Milestone 6 Stage B: the painted 16x16 cells. `spriteFrame` resolves a cell name to its sheet
// rect straight from the layout table (no registry coupling — the painters name their own cells),
// and `drawSpriteFrame` paints it nearest-neighbour, answering false when the sheet is missing so
// the procedural stub below keeps running. Both are Node-safe; `atlases` defaults to null.
import { farmerWalkFrame, monsterAnimFrame, npcWalkFrame, spriteFrame } from '../ruleset/spriteLayout.js';
import { drawSpriteFrame } from './spriteArt.js';

/**
 * The tool-swing badge: a short arc between the farmer and the worked tile, state in / pixels out
 * (`farmer.swing` counts down in `Player.tick`). Painted over the body in BOTH the procedural and
 * the Stage B sprite branch, so the swing feedback never depends on which art is loaded. `top` is
 * the body's top edge in art px (the sprite branch passes the cell's top, the procedural branch its
 * `PLAYER_ART_HEIGHT` row).
 */
function paintToolSwing(ctx, farmer, dir, top) {
  if (farmer.swing <= 0) return;
  const swing = 1 - farmer.swing / 0.18;
  const reach = 9 + swing * 5;
  ctx.fillStyle = TOOLS[farmer.tool].color;
  ctx.fillRect(Math.round(dir.x * reach) - 2, Math.round(top + 7 + dir.y * reach) - 2, 4, 4);
  ctx.fillStyle = '#8a6a3f';
  ctx.fillRect(Math.round(dir.x * 4), Math.round(top + 6 + dir.y * 4), 2, 2);
}

/**
 * The placeholder farmer, painted at ART scale: the wrapper anchors at the feet point in sim px and
 * scales up by `PIXEL_ZOOM`, so the 16-px art below is unchanged — the source's own farmers are 16-px
 * sprites drawn at `pixelZoom = 4` over sim-scale bounding boxes (`Game1.cs` L101). The feet land on
 * the bounding box's bottom edge, straight from `Character.feetPoint`, so the shadow and the collision
 * box can never disagree.
 *
 * Milestone 6 Stage B: with the bundle loaded the farmer's painted cell (registry `characters` map)
 * replaces the procedural body — the shadow and the tool swing stay, and the walk bob still lifts the
 * sprite exactly as it lifts the body it replaces. `atlases` null keeps the Stage A stub (the tests).
 * @param {CanvasRenderingContext2D} ctx @param {Player} farmer
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B bundle
 */
function paintPlayerArt(ctx, farmer, atlases = null) {
  const feet = farmer.feetPoint();
  const moving = farmer.isMoving() === true;
  const bob = moving ? Math.round(Math.sin(farmer.walkPhase) * 1.5) : 0;
  const dir = FACING_VECTOR[farmer.facingDirection];

  // SIM -> ART wrapper: origin at the rounded feet anchor, then `PIXEL_ZOOM` up. Everything below is
  // art px relative to the feet (x = 0, y = 0), exactly as it was when the sim itself ran at 16.
  ctx.save();
  ctx.translate(Math.round(feet.x), Math.round(feet.y));
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  const x = 0;
  const y = 0;

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x - 6, y - 2, 12, 3);

  // Stage C (Q-167): the 4-direction walk sheet. `farmerWalkFrame` maps facing + walkPhase onto
  // `[stepL, idle, stepR, idle]` (idle draws the facing's standing frame). The drawn frames carry
  // the gait themselves, so the old sine bob is NOT applied here. Q-182: the cells are 16x32 (the
  // sprite's boot outline sits on row 30, row 31 is the transparent margin) — drawn at x-8, y-31
  // so that boot rim lands on the feet line (y-1) like the old 16x16 cell; the swing anchors at
  // hand height (the arm block spans rows 19-22 → y-12..y-9).
  const walkFrame = farmerWalkFrame(farmer.facingDirection, moving, farmer.walkPhase);
  if (walkFrame && drawSpriteFrame(ctx, walkFrame, atlases, x - 8, y - 31)) {
    paintToolSwing(ctx, farmer, dir, y - 18);
    ctx.restore();
    return;
  }

  // Stage B fallback: the single 16x16 farmer cell, still with the old walk bob. The cell's bottom
  // sits on the feet (y = 0); the bob lifts it with the body, so the swing anchors at `y - 16 + bob`.
  const sprite = spriteFrame('characters_npcs', 'farmer');
  if (sprite && drawSpriteFrame(ctx, sprite, atlases, x - 8, y - 16 + bob)) {
    paintToolSwing(ctx, farmer, dir, y - 16 + bob);
    ctx.restore();
    return;
  }

  const top = y - PLAYER_ART_HEIGHT + bob;
  ctx.fillStyle = COLORS.playerPants;
  ctx.fillRect(x - 4, top + 9, 8, 5);
  ctx.fillStyle = COLORS.playerShirt;
  ctx.fillRect(x - 5, top + 4, 10, 6);
  ctx.fillStyle = COLORS.playerSkin;
  ctx.fillRect(x - 4, top, 8, 5);
  ctx.fillStyle = COLORS.playerHat;
  ctx.fillRect(x - 6, top - 2, 12, 3);
  ctx.fillRect(x - 4, top - 4, 8, 2);

  // Eyes only when facing the camera; side-on gets one eye, away gets none.
  ctx.fillStyle = '#2b2018';
  if (farmer.facingDirection === FACING.DOWN) {
    ctx.fillRect(x - 3, top + 2, 2, 2);
    ctx.fillRect(x + 1, top + 2, 2, 2);
  } else if (farmer.facingDirection === FACING.LEFT) {
    ctx.fillRect(x - 3, top + 2, 2, 2);
  } else if (farmer.facingDirection === FACING.RIGHT) {
    ctx.fillRect(x + 1, top + 2, 2, 2);
  }

  // Tool swing: a short arc between the farmer and the worked tile.
  paintToolSwing(ctx, farmer, dir, top);

  ctx.restore();
}

/**
 * Phase 13 + M4: the mine's monster art — anchored the way the sim anchors it:
 * `Monster.setTilePosition` (Monster.js L309-315, NPC.cs L7163-7166) puts the sprite
 * origin at the tile's **top-left** (`position = { x: tileX * 64, y: tileY * 64 }`), so the
 * art is centred on the tile and its feet sit near the tile's bottom edge. Gated on the nominal
 * `isMonster` tag (Rule 4 — no cross-port `instanceof`); the health bar reads `health` /
 * `maxHealth` (Monster.js L165-167, L258-273) straight off the ported fields, so a hit you just
 * landed is visible without the damage number.
 *
 * M4 branches the body on the nominal `archetype` tag — the four band monsters each get one
 * palette and silhouette, and the untagged case keeps the Phase 13 slime blob (the seam is gone
 * from generated mines, but test rigs and any future untagged monster still paint). The bar sits
 * just above each silhouette's top so nothing overlaps.
 *
 * Milestone 6 Stage B: with the bundle loaded the archetype's painted cell (registry `monsters` map;
 * an untagged monster maps to the slime) replaces the procedural body — the shadow above and the
 * health bar below stay, and the bar parks just above the 16-px cell's top edge. `atlases` null
 * keeps the Stage A stubs (the tests).
 * @param {CanvasRenderingContext2D} ctx @param {import('../../../js/characters/Monster.js').Monster} monster
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B bundle
 */
function monsterPx(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

/**
 * M19 (Q-197): the scarecrow figure a Scarecrow Mimic wears while disguised — a straw man on a
 * post with a patched coat, sack head and wide hat. `glint` draws the tell: the head shifts
 * `headShift` (-1/0/1) toward the farmer and two red eye-lights catch instead of stitched eyes.
 */
function paintScarecrowFigure(ctx, { glint = false, headShift = 0 } = {}) {
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(-7, -2, 14, 3);
  // post + crossbar arms
  ctx.fillStyle = '#5a4028';
  ctx.fillRect(-1, -26, 2, 28);
  ctx.fillRect(-10, -18, 20, 2);
  // straw at the sleeve ends + neck
  ctx.fillStyle = '#d9b552';
  ctx.fillRect(-13, -19, 4, 2); ctx.fillRect(9, -19, 4, 2);
  ctx.fillRect(-13, -17, 2, 3); ctx.fillRect(11, -17, 2, 3);
  ctx.fillRect(-4, -22, 8, 2);
  // patched coat
  ctx.fillStyle = '#6b5a45';
  ctx.fillRect(-6, -20, 12, 12);
  ctx.fillStyle = '#7d6a52';
  ctx.fillRect(-5, -18, 10, 3);
  ctx.fillStyle = '#8a7a60';
  ctx.fillRect(1, -15, 4, 4);
  ctx.fillStyle = '#4a3d2e';
  ctx.fillRect(-6, -9, 12, 1);
  ctx.fillStyle = '#d9b552';
  for (let i = -5; i <= 5; i += 2) ctx.fillRect(i, -8, 1, 2);
  // burlap sack head + wide hat
  const hx = -4 + (Number(headShift) || 0);
  ctx.fillStyle = '#b89b6a';
  ctx.fillRect(hx, -31, 8, 9);
  ctx.fillStyle = '#9c8256';
  ctx.fillRect(hx, -24, 8, 1);
  ctx.fillStyle = '#4a3a2a';
  ctx.fillRect(hx - 3, -32, 14, 2);
  ctx.fillStyle = '#5c4a36';
  ctx.fillRect(hx - 1, -36, 10, 4);
  ctx.fillStyle = '#d9b552';
  ctx.fillRect(hx, -31, 8, 1);
  if (glint) {
    ctx.fillStyle = '#ff4d3a';
    ctx.fillRect(hx + 1, -28, 2, 2);
    ctx.fillRect(hx + 5, -28, 2, 2);
    ctx.fillStyle = '#ffd0c0';
    monsterPx(ctx, hx + 1, -28, '#ffd0c0');
    monsterPx(ctx, hx + 5, -28, '#ffd0c0');
  } else {
    ctx.fillStyle = '#3a2e20';
    ctx.fillRect(hx + 1, -28, 2, 2);
    ctx.fillRect(hx + 5, -28, 2, 2);
    ctx.fillRect(hx + 2, -23, 4, 1);
  }
}

/**
 * M19 (Q-197): the Wisp-Lure's decoy tell — a broken cold ring and a washed-out flame stub over the
 * disguised lure while its gutter pulse is up (`monster.wispTell`).
 */
function paintWispGutterTell(ctx) {
  ctx.fillStyle = 'rgba(111,196,216,0.78)';
  ctx.fillRect(-11, -16, 2, 2); ctx.fillRect(-11, -8, 2, 2);
  ctx.fillRect(9, -16, 2, 2); ctx.fillRect(9, -8, 2, 2);
  ctx.fillRect(-4, -20, 2, 1); ctx.fillRect(2, -20, 2, 1);
  ctx.fillStyle = 'rgba(16,34,44,0.55)';
  ctx.fillRect(-5, -15, 10, 8);
  ctx.fillStyle = 'rgba(216,244,248,0.85)';
  ctx.fillRect(-1, -7, 2, 3);
}

function paintMonsterArt(ctx, monster, atlases = null) {
  if (monster.isMonster !== true) return; // the nominal tag — the base Character answers false
  if (monster.health <= 0) return; // the dead are removed from `characters` by `onMonsterKilled`; never paint one

  const pos = monster.position ?? { x: 0, y: 0 };
  const size = monster.tileSize ?? SIM_TILE;
  // Tile centre for x; near the tile's bottom edge for y, so the monster stands on the floor.
  const ax = pos.x + size / 2;
  const ay = pos.y + size - 8;

  // M13 (Q-192): a flinching monster (Night-1 watcher whisper) shudders sideways briefly.
  const flinch = Number.isFinite(monster.flinch) && monster.flinch > 0 ? monster.flinch : 0;
  const flinchShift = flinch > 0 ? Math.sin((monster.animTime ?? 0) * 52) * 5 * flinch : 0;
  ctx.save();
  ctx.translate(Math.round(ax + flinchShift), Math.round(ay));
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);

  // M19 (Q-197): a disguised Scarecrow Mimic IS the scarecrow — the same silhouette as a real
  // one, with no health bar and no telegraph. Its only tell (`tellGlint` / `tellHeadShift`, tagged
  // by the shell from `scarecrowTellAt`) is the head turning toward the farmer with red eye-lights.
  if (monster.archetype === 'scarecrowMimic' && monster.disguised === true) {
    paintScarecrowFigure(ctx, {
      glint: monster.tellGlint === true,
      headShift: Number(monster.tellHeadShift) || 0,
    });
    ctx.restore();
    return;
  }

  // Shadow first, then the body — the same ART-scale primitives as the farmer. The Wisp-Lure
  // floats, so it gets a smaller shadow; everything else plants a full-width one.
  const floating = monster.archetype === 'wispLure';
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  if (floating) ctx.fillRect(-4, -2, 8, 3);
  else ctx.fillRect(-6, -2, 12, 3);

  // Q-167 Stage C / Q-173: the 4-frame `monster_anim` loop (the shell tags `monster.animTime` with
  // the real-time drift plus a per-monster position offset so packs do not move in lockstep).
  // Q-173 grew the loop cells to 32x32: they draw bottom-centre at (-16, -34) — ~2 tiles tall
  // visually while the collision box stays one tile — and the health bar / telegraph anchor to
  // the DRAWN cell height, so the 16x16 `monsters_items` fallback and the procedural branch keep
  // their old -8/-18 anchors. A missing sheet/cell falls back to the Stage B single cell, then the
  // procedural body below.
  const animFrame = monsterAnimFrame(
    monster.archetype,
    (monster.animTime ?? 0) + (pos.x * 0.01) + (pos.y * 0.013),
  );
  let spriteW = 16;
  let spriteH = 16;
  let drewSprite = false;
  if (animFrame != null) {
    const big = animFrame.sw >= 32;
    drewSprite = drawSpriteFrame(ctx, animFrame, atlases, big ? -16 : -8, big ? -34 : -18);
    if (drewSprite) { spriteW = animFrame.sw; spriteH = animFrame.sh; }
  }
  if (!drewSprite) {
    // Stage B: the cell's bottom edge (-2) meets the shadow's top edge, so the monster still
    // stands on its shadow; the health bar parks 1 px above the cell's top (-18).
    const sprite = spriteFrame('monsters_items', monster.archetype ?? 'slime');
    drewSprite = sprite != null && drawSpriteFrame(ctx, sprite, atlases, -8, -18);
    if (drewSprite) { spriteW = 16; spriteH = 16; }
  }
  if (drewSprite) {
    const top = -2 - spriteH;
    const barW = spriteW >= 32 ? 20 : 16;
    const barX = -Math.floor(barW / 2);
    const barY = top - 4;
    const max = monster.maxHealth > 0 ? monster.maxHealth : 1;
    const frac = clamp01(monster.health / max);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(barX, barY, barW, 3);
    ctx.fillStyle = COLORS.healthBar;
    ctx.fillRect(barX, barY, Math.round(barW * frac), 3);
    // Q-172: while The Wailer winds up its scream, pale rings ripple outward from its maw.
    if (monster.archetype === 'wailer' && monster.wailing === true) {
      const progress = clamp01(typeof monster.wailPulse === 'number' ? monster.wailPulse : 0.5);
      const ring = Math.round(10 + progress * 13);
      const cy = top + Math.round(spriteH * 0.42);
      ctx.fillStyle = progress > 0.55 ? 'rgba(238,230,208,0.82)' : 'rgba(200,190,170,0.62)';
      ctx.fillRect(-ring, cy - 1, ring * 2, 2);
      ctx.fillRect(-ring + 4, cy - ring + 6, (ring - 4) * 2, 1);
      ctx.fillRect(-ring + 4, cy + ring - 7, (ring - 4) * 2, 1);
      ctx.fillRect(-Math.round(ring * 1.5), cy - 4, 2, 8);
      ctx.fillRect(Math.round(ring * 1.5) - 2, cy - 4, 2, 8);
      ctx.fillRect(-ring, cy - 1 - Math.round(ring * 0.6), 2, Math.round(ring * 0.6));
      ctx.fillRect(ring - 2, cy - 1 - Math.round(ring * 0.6), 2, Math.round(ring * 0.6));
      ctx.fillRect(-ring, cy + 1, 2, Math.round(ring * 0.6));
      ctx.fillRect(ring - 2, cy + 1, 2, Math.round(ring * 0.6));
    }
    // Milestone 9: the threat telegraph (a pulsing warning tick above the bar and a floor ring)
    // when the shell has tagged this monster as within striking distance of the farmer.
    const spriteTelegraph = typeof monster.threatTelegraph === 'number' ? monster.threatTelegraph : 0;
    if (spriteTelegraph >= 0.5) {
      const pulse = typeof monster.threatPulse === 'number' ? monster.threatPulse : 0.6;
      ctx.fillStyle = pulse > 0.5 ? 'rgba(255,110,70,0.88)' : 'rgba(255,160,96,0.6)';
      ctx.fillRect(-1, barY - 11, 2, 5);
      ctx.fillRect(-1, barY - 5, 2, 2);
      const hw = Math.floor(spriteW / 2);
      ctx.fillRect(-hw - 2, 1, hw * 2 + 4, 2);
      ctx.fillRect(-hw - 3, -1, 2, 2);
      ctx.fillRect(hw + 1, -1, 2, 2);
    }
    // M19 (Q-197): the Wisp-Lure decoy tell overlay (disguised + wispTell up).
    if (monster.archetype === 'wispLure' && monster.disguised === true && monster.wispTell === true) {
      paintWispGutterTell(ctx);
    }
    ctx.restore();
    return;
  }

  // `barTop`: where the health bar sits — just above the silhouette's tallest pixel. The
  // procedural bodies are the no-atlas fallback (Q-173 keeps them detailed but 16x16-anchored).
  let barTop;
  let barFill = COLORS.slimeHi; // the untagged slime keeps its Phase 13 green bar
  switch (monster.archetype) {
    case 'blightCrawler': {
      // Low, wide blight hound: plated back, blight sore, four splayed legs, split mandibles.
      ctx.fillStyle = '#2b1c44';
      ctx.fillRect(-9, -6, 2, 5); ctx.fillRect(7, -6, 2, 5);
      ctx.fillRect(-8, -2, 2, 3); ctx.fillRect(6, -2, 2, 3);
      ctx.fillStyle = COLORS.crawlerBody;
      ctx.fillRect(-7, -8, 14, 7);
      ctx.fillRect(-5, -11, 10, 3);
      ctx.fillRect(-3, -13, 6, 2);
      ctx.fillStyle = '#7a5aa8';
      ctx.fillRect(-3, -14, 2, 2); ctx.fillRect(2, -13, 2, 2);
      ctx.fillStyle = '#d86a2e';
      ctx.fillRect(-5, -7, 3, 2);
      ctx.fillStyle = '#ffe08a';
      monsterPx(ctx, 0, 0, '#d86a2e');
      ctx.fillRect(-4, -5, 2, 2);
      ctx.fillStyle = '#9ad06a';
      ctx.fillRect(0, -1, 1, 2);
      ctx.fillStyle = COLORS.crawlerEye;
      ctx.fillRect(-6, -6, 3, 2); // big red eyes
      ctx.fillRect(3, -6, 3, 2);
      ctx.fillRect(-2, -8, 1, 1); ctx.fillRect(1, -8, 1, 1);
      ctx.fillStyle = '#ffe0d8';
      ctx.fillRect(-5, -6, 1, 1); ctx.fillRect(4, -6, 1, 1);
      ctx.fillStyle = '#f4f0e4';
      monsterPx(ctx, -2, -1, '#f4f0e4'); monsterPx(ctx, 1, -1, '#f4f0e4');
      ctx.fillStyle = '#120a20';
      ctx.fillRect(-1, -3, 2, 3);
      barTop = -19;
      barFill = COLORS.healthBar;
      break;
    }
    case 'wispLure': {
      // Cold corpse-light: jagged flame tongues, pale skull mask, dark sunken sockets and maw.
      ctx.fillStyle = '#6fc4d8';
      ctx.fillRect(-2, -20, 4, 4);
      ctx.fillRect(-6, -17, 12, 5);
      ctx.fillStyle = COLORS.wispBody;
      ctx.fillRect(-7, -14, 14, 9);
      ctx.fillRect(-5, -17, 10, 4);
      ctx.fillRect(-4, -5, 8, 3);
      ctx.fillStyle = '#6fc4d8';
      ctx.fillRect(-1, -2, 2, 3);
      ctx.fillStyle = '#d8f4f8';
      ctx.fillRect(-4, -14, 8, 8);
      ctx.fillStyle = '#122832';
      ctx.fillRect(-4, -12, 2, 2); ctx.fillRect(2, -12, 2, 2);
      monsterPx(ctx, -3, -11, '#ffffff'); monsterPx(ctx, 3, -11, '#ffffff');
      ctx.fillRect(-1, -9, 2, 3);
      ctx.fillStyle = '#f4f8f8';
      monsterPx(ctx, -1, -9, '#f4f8f8'); monsterPx(ctx, 1, -9, '#f4f8f8');
      ctx.fillStyle = '#3f7f8f';
      ctx.fillRect(-5, -10, 1, 2); ctx.fillRect(4, -10, 1, 2);
      barTop = -23;
      barFill = COLORS.healthBar;
      break;
    }
    case 'hollowed': {
      // Branch-antlered guardian: hood, black face void, blazing eyes, hollow chest, clawed arms.
      ctx.fillStyle = '#3a3330';
      ctx.fillRect(-5, -20, 1, 5); ctx.fillRect(4, -20, 1, 5);
      ctx.fillRect(-7, -18, 3, 1); ctx.fillRect(4, -18, 3, 1);
      ctx.fillStyle = '#2f2f39';
      ctx.fillRect(-5, -16, 10, 5);
      ctx.fillStyle = '#101018';
      ctx.fillRect(-4, -15, 8, 4);
      ctx.fillStyle = COLORS.hollowedEye;
      ctx.fillRect(-3, -14, 2, 2); ctx.fillRect(1, -14, 2, 2);
      monsterPx(ctx, -3, -14, '#ffffff'); monsterPx(ctx, 1, -14, '#ffffff');
      ctx.fillStyle = COLORS.hollowedBody;
      ctx.fillRect(-5, -11, 10, 11);
      ctx.fillStyle = '#3a3a46';
      ctx.fillRect(-4, -9, 8, 5);
      ctx.fillStyle = '#101016';
      ctx.fillRect(-3, -8, 6, 3);
      monsterPx(ctx, 0, -6, '#b8b8c8');
      ctx.fillStyle = '#353540';
      ctx.fillRect(-8, -10, 3, 9); ctx.fillRect(5, -10, 3, 9);
      ctx.fillStyle = '#6a6a78';
      monsterPx(ctx, -8, -1, '#6a6a78'); monsterPx(ctx, -6, 0, '#6a6a78'); monsterPx(ctx, 7, -1, '#6a6a78'); monsterPx(ctx, 5, 0, '#6a6a78');
      ctx.fillStyle = '#25252f';
      ctx.fillRect(-4, -1, 2, 2); ctx.fillRect(0, 0, 2, 1); ctx.fillRect(3, -1, 2, 2);
      barTop = -25;
      barFill = COLORS.healthBar;
      break;
    }
    case 'deepDweller': {
      // Heavy plated burrower: rust plates, ivory tusks, amber eyes, clawed forelimbs.
      ctx.fillStyle = COLORS.dwellerBody;
      ctx.fillRect(-7, -10, 14, 10);
      ctx.fillRect(-4, -13, 8, 3);
      ctx.fillStyle = '#9a6236';
      ctx.fillRect(-4, -12, 8, 2);
      ctx.fillRect(-6, -8, 12, 2);
      ctx.fillStyle = '#57321c';
      ctx.fillRect(-6, -3, 12, 2);
      ctx.fillStyle = '#d8b544';
      ctx.fillRect(-4, -14, 2, 2); monsterPx(ctx, -3, -14, '#fff0b0');
      ctx.fillStyle = '#e8d8b0';
      ctx.fillRect(-6, -5, 2, 2); monsterPx(ctx, -7, -8, '#fff4d8'); ctx.fillRect(-7, -7, 1, 3);
      ctx.fillRect(4, -5, 2, 2); 
      ctx.fillRect(6, -7, 1, 3); monsterPx(ctx, 6, -8, '#fff4d8');
      ctx.fillStyle = COLORS.dwellerEye;
      ctx.fillRect(-3, -11, 2, 2); ctx.fillRect(1, -11, 2, 2);
      monsterPx(ctx, -2, -11, '#ffe08a'); monsterPx(ctx, 2, -11, '#ffe08a');
      ctx.fillStyle = '#6f4226';
      ctx.fillRect(-9, -8, 3, 7); ctx.fillRect(6, -8, 3, 7);
      ctx.fillStyle = '#e8d8b0';
      monsterPx(ctx, -9, -1, '#e8d8b0'); monsterPx(ctx, -7, 0, '#e8d8b0'); monsterPx(ctx, 9, -1, '#e8d8b0'); monsterPx(ctx, 7, 0, '#e8d8b0');
      barTop = -19;
      barFill = COLORS.healthBar;
      break;
    }
    case 'wailer': {
      // Q-172/173: tall pale corpse in wet rags, black eye pits, gaping red maw, long claws.
      ctx.fillStyle = '#181b24';
      ctx.fillRect(-4, -20, 8, 6); ctx.fillRect(-6, -16, 2, 6); ctx.fillRect(4, -16, 2, 6);
      ctx.fillStyle = COLORS.wailerBody;
      ctx.fillRect(-3, -20, 6, 7);
      ctx.fillStyle = '#ece8dc';
      ctx.fillRect(-2, -20, 4, 1);
      ctx.fillStyle = '#07070c';
      ctx.fillRect(-3, -18, 2, 2); ctx.fillRect(1, -18, 2, 2);
      monsterPx(ctx, -2, -18, COLORS.wailerEye); monsterPx(ctx, 2, -18, COLORS.wailerEye);
      ctx.fillStyle = '#12070b';
      ctx.fillRect(-2, -16, 4, 3);
      ctx.fillStyle = '#6a1f2a';
      ctx.fillRect(-1, -15, 2, 2);
      ctx.fillStyle = '#f4f0e4';
      monsterPx(ctx, -2, -16, '#f4f0e4'); monsterPx(ctx, 1, -15, '#f4f0e4');
      ctx.fillStyle = '#8f8a80';
      ctx.fillRect(-1, -13, 2, 2);
      ctx.fillStyle = COLORS.wailerBody;
      ctx.fillRect(-3, -11, 6, 6);
      ctx.fillStyle = '#7f7a72';
      ctx.fillRect(-1, -10, 3, 1); ctx.fillRect(-1, -8, 3, 1);
      ctx.fillStyle = COLORS.wailerRag;
      ctx.fillRect(-5, -5, 10, 3);
      ctx.fillStyle = '#465066';
      ctx.fillRect(-5, -5, 10, 1);
      ctx.fillRect(-5, -2, 2, 2); ctx.fillRect(3, -2, 2, 2); ctx.fillRect(-1, -2, 2, 1);
      ctx.fillStyle = COLORS.wailerShade;
      ctx.fillRect(-4, -2, 2, 2); ctx.fillRect(2, -2, 2, 2);
      ctx.fillStyle = COLORS.wailerBody;
      ctx.fillRect(-7, -9, 3, 4); ctx.fillRect(4, -9, 3, 4);
      ctx.fillRect(-8, -11, 4, 2); ctx.fillRect(4, -11, 4, 2);
      ctx.fillStyle = '#ece8dc';
      ctx.fillRect(-8, -5, 1, 4); ctx.fillRect(-6, -4, 1, 3); ctx.fillRect(7, -5, 1, 4); ctx.fillRect(5, -4, 1, 3);
      barTop = -24;
      barFill = COLORS.healthBar;
      break;
    }
    case 'scarecrowMimic': {
      // M19 (Q-197): the disguise is off — a lanky straw thing on splintered post legs, ragged coat
      // arms flung wide, a lolling sack head with two burning eyes and an askew hat.
      ctx.fillStyle = '#5a4028';
      ctx.fillRect(-9, -10, 3, 10); ctx.fillRect(6, -10, 3, 10);
      ctx.fillRect(-4, -8, 2, 8); ctx.fillRect(2, -8, 2, 8);
      ctx.fillStyle = '#d9b552';
      ctx.fillRect(-10, -9, 2, 3); ctx.fillRect(8, -9, 2, 3);
      ctx.fillRect(-6, -24, 1, 3); ctx.fillRect(-3, -25, 1, 4); ctx.fillRect(2, -25, 1, 4); ctx.fillRect(5, -24, 1, 3);
      ctx.fillStyle = '#6b5a45';
      ctx.fillRect(-6, -18, 12, 9);
      ctx.fillStyle = '#7d6a52';
      ctx.fillRect(-5, -16, 10, 2);
      ctx.fillStyle = '#4a3d2e';
      ctx.fillRect(-6, -11, 3, 3); ctx.fillRect(-1, -10, 2, 2); ctx.fillRect(3, -11, 3, 2);
      ctx.fillStyle = '#8a7a60';
      ctx.fillRect(2, -15, 4, 3);
      ctx.fillStyle = '#b89b6a';
      ctx.fillRect(-5, -27, 9, 8);
      ctx.fillStyle = '#9c8256';
      ctx.fillRect(-5, -20, 9, 1);
      ctx.fillStyle = '#ff4d3a';
      ctx.fillRect(-4, -24, 3, 2); ctx.fillRect(1, -24, 3, 2);
      ctx.fillStyle = '#ffd0c0';
      monsterPx(ctx, -4, -24, '#ffd0c0'); monsterPx(ctx, 1, -24, '#ffd0c0');
      ctx.fillStyle = '#2a1c14';
      ctx.fillRect(-3, -21, 6, 2);
      ctx.fillStyle = '#f4f0e4';
      monsterPx(ctx, -2, -21, '#f4f0e4'); monsterPx(ctx, 1, -21, '#f4f0e4');
      ctx.fillStyle = '#5c4a36';
      ctx.fillRect(-8, -29, 12, 2);
      ctx.fillRect(-4, -33, 8, 4);
      ctx.fillStyle = '#d9b552';
      ctx.fillRect(-2, -34, 4, 1);
      ctx.fillStyle = '#8a7a60';
      ctx.fillRect(-11, -16, 4, 3); ctx.fillRect(7, -16, 4, 3);
      ctx.fillStyle = '#d9b552';
      ctx.fillRect(-13, -15, 2, 1); ctx.fillRect(-13, -13, 2, 1);
      ctx.fillRect(11, -15, 2, 1); ctx.fillRect(11, -13, 2, 1);
      barTop = -37;
      barFill = COLORS.healthBar;
      break;
    }
    default: {
      // The Phase 13 slime fallback: sickly green blob with asymmetric eyes and a bone shard.
      ctx.fillStyle = COLORS.slimeBody;
      ctx.fillRect(-6, -10, 12, 10);
      ctx.fillRect(-4, -12, 8, 2);
      ctx.fillRect(-2, -13, 4, 1);
      ctx.fillStyle = '#356626';
      ctx.fillRect(-6, -3, 12, 3);
      ctx.fillStyle = COLORS.slimeHi;
      ctx.fillRect(-4, -11, 4, 3);
      ctx.fillStyle = '#1e3a14';
      ctx.fillRect(-4, -7, 2, 2);
      ctx.fillRect(2, -7, 2, 2);
      ctx.fillRect(-1, -4, 3, 1);
      ctx.fillStyle = '#f2e06a';
      monsterPx(ctx, -3, -7, '#f2e06a'); monsterPx(ctx, 3, -7, '#f2e06a');
      ctx.fillStyle = '#d8d2c0';
      ctx.fillRect(0, -3, 2, 1);
      ctx.fillStyle = '#82c95e';
      monsterPx(ctx, 4, -10, '#82c95e'); monsterPx(ctx, -5, -5, '#82c95e');
      barTop = -18;
      break;
    }
  }

  // Health bar above the head: the fraction of `maxHealth` still standing, in the sim's own numbers.
  const max = monster.maxHealth > 0 ? monster.maxHealth : 1;
  const frac = clamp01(monster.health / max);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(-8, barTop, 16, 3);
  ctx.fillStyle = barFill;
  ctx.fillRect(-8, barTop, Math.round(16 * frac), 3);

  // Milestone 9: the threat telegraph (a pulsing warning tick above the bar and a floor ring)
  // when the shell has tagged this monster as within striking distance of the farmer.
  const telegraph = typeof monster.threatTelegraph === 'number' ? monster.threatTelegraph : 0;
  if (telegraph >= 0.5) {
    const pulse = typeof monster.threatPulse === 'number' ? monster.threatPulse : 0.6;
    ctx.fillStyle = pulse > 0.5 ? 'rgba(255,110,70,0.88)' : 'rgba(255,160,96,0.6)';
    ctx.fillRect(-1, barTop - 11, 2, 5);
    ctx.fillRect(-1, barTop - 5, 2, 2);
    ctx.fillRect(-10, 1, 20, 2);
    ctx.fillRect(-11, -1, 2, 2);
    ctx.fillRect(9, -1, 2, 2);
  }

  // M19 (Q-197): the Wisp-Lure decoy tell overlay (disguised + wispTell up).
  if (monster.archetype === 'wispLure' && monster.disguised === true && monster.wispTell === true) {
    paintWispGutterTell(ctx);
  }

  ctx.restore();
}

/**
 * Milestone 3: the townsfolk art — a small villager bust per portrait id, anchored the way the sim
 * anchors it (tile top-left + half a tile across, near the tile's bottom edge — the same self-anchoring
 * as {@link paintMonsterArt}). Gated on the nominal `isNpc` tag, never `isMonster`: the townsfolk are
 * lean plain objects parked at their routine anchors, not ported `Character`s. One palette per portrait
 * id keeps all four townsfolk readable at a glance in the Crossroads crowd.
 *
 * Milestone 6 Stage B: with the bundle loaded the portrait's painted cell (registry `npcs` map)
 * replaces the procedural villager; an unknown portrait answers `null` and keeps the palette stub.
 * The shadow and the name tag stay either way. `atlases` null keeps the Stage A stub (the tests).
 * @param {CanvasRenderingContext2D} ctx @param {object} npc the shell's NpcActor (`npc.portrait`, `npc.name`)
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B bundle
 */
function paintNpcArt(ctx, npc, atlases = null) {
  if (npc.isNpc !== true) return; // the nominal tag — only the shell's NpcActors carry it

  // Portrait palettes: shirt / hat / skin, one per townsfolk portrait id.
  const PALETTES = {
    gideon: { shirt: '#7a3b2e', hat: '#3d2a20', skin: '#c9976b' },
    clara: { shirt: '#3e6b4f', hat: '#28402f', skin: '#d9ab7f' },
    vance: { shirt: '#33506e', hat: '#1f3247', skin: '#c4906a' },
    marge: { shirt: '#a06a2c', hat: '#6b4519', skin: '#d9ab7f' },
  };
  const pal = PALETTES[npc.portrait] ?? { shirt: '#5b5b6e', hat: '#3a3a46', skin: '#cba17a' };

  const pos = npc.position ?? { x: 0, y: 0 };
  const size = npc.tileSize ?? SIM_TILE;
  const ax = pos.x + size / 2;
  const ay = pos.y + size - 8;

  ctx.save();
  ctx.translate(Math.round(ax), Math.round(ay));
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);

  // Shadow, then the villager: legs, torso, head, hat — the same ART-scale primitives as the farmer.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(-6, -2, 12, 3);

  // Q-167 Stage C: townsfolk walking their Overworld commute routes draw the 4-direction
  // `npc_walk` frames (parkTownsfolk sets `facingDirection`/`isMoving`/`walkPhase`); stationary
  // townsfolk, a missing sheet or an unknown portrait keep the Stage B single cell below.
  // Q-182: the walk cells are 16x32 and draw at (-8, -33) so the boot rim (row 30) lands at -3,
  // the same rim height the old 16x16 cell's bottom row had over the shadow.
  const walkFrame = npcWalkFrame(npc.portrait, npc.facingDirection, npc.isMoving === true, npc.walkPhase ?? 0);
  let drewNpc = walkFrame != null && drawSpriteFrame(ctx, walkFrame, atlases, -8, -33);
  if (!drewNpc) {
    // Stage B: the cell's bottom edge (-2) meets the shadow's top edge, exactly like the monsters.
    const sprite = spriteFrame('characters_npcs', npc.portrait);
    drewNpc = sprite != null && drawSpriteFrame(ctx, sprite, atlases, -8, -18);
  }
  if (drewNpc) {
    ctx.restore();
  } else {
    ctx.fillStyle = '#2f2a24'; // pants
    ctx.fillRect(-4, -4, 3, 4);
    ctx.fillRect(1, -4, 3, 4);
    ctx.fillStyle = pal.shirt; // torso
    ctx.fillRect(-5, -11, 10, 7);
    ctx.fillStyle = pal.skin; // head
    ctx.fillRect(-4, -16, 8, 5);
    ctx.fillStyle = pal.hat; // hat brim + crown
    ctx.fillRect(-6, -16, 12, 2);
    ctx.fillRect(-4, -19, 8, 3);

    // Eyes — a facing hint if the actor carries one, otherwise both eyes on.
    ctx.fillStyle = '#2b2018';
    ctx.fillRect(-3, -14, 2, 2);
    ctx.fillRect(1, -14, 2, 2);

    ctx.restore();
  }

  // Name tag: small, dim, only when the actor is near enough to talk to (the shell sets `nearby`).
  if (npc.nearby === true) {
    ctx.save();
    ctx.translate(Math.round(ax), Math.round(ay));
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(npc.name ?? '???', 1, -23);
    ctx.fillStyle = '#e8d9b0';
    ctx.fillText(npc.name ?? '???', 0, -24);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Painters
//
// Anything painted by a location or by an entity is in SIM pixels: `GameLocation.draw` puts the
// viewport translate on the context once, for the whole scene, which is the canvas stand-in for the
// source's `new SpriteBatch(transformMatrix: viewportMatrix)`. So none of these subtract a camera.
//
// Phase 11.0: each painter opens with a SIM -> ART wrapper — translate to its anchor in sim px, scale
// up by `PIXEL_ZOOM` — so the 16-px placeholder art below is unchanged. That wrapper is the demo's
// stand-in for the source drawing 16-px sprites at `pixelZoom = 4` over sim-scale geometry.
// ---------------------------------------------------------------------------

/**
 * Q-168: the `interiors` / `interior_big` cell a prop draws from. Multi-tile furniture picks its
 * larger frame by kind + footprint (2x2 bed -> bedBig, 2x2 table -> tableBig, 2x1 counter ->
 * counterWide, 2x1 window -> windowWide, rug -> rug); every other kind uses its own name.
 * @param {object} prop a HollowProp (kind, tx, ty, w?, h?)
 * @returns {string}
 */
function interiorPropCell(prop) {
  const w = prop.w ?? 1;
  const h = prop.h ?? 1;
  if (prop.kind === 'bed' && w >= 2 && h >= 2) return 'bedBig';
  if (prop.kind === 'table' && w >= 2 && h >= 2) return 'tableBig';
  if (prop.kind === 'counter') {
    if (w >= 3) return 'counterLong';
    if (w >= 2) return 'counterWide';
  }
  if (prop.kind === 'window' && w >= 2) return prop.variant === 1 ? 'windowChapel' : 'windowWide';
  if (prop.kind === 'stove' && w >= 2 && h >= 2) return 'hearthBig';
  if (prop.kind === 'furnace' && w >= 2 && h >= 2) return 'furnaceBig';
  if (prop.kind === 'anvil' && w >= 2) return 'anvilWide';
  if (prop.kind === 'rack' && w >= 2) return 'rackWide';
  if (prop.kind === 'press' && w >= 2 && h >= 2) return 'pressBig';
  if (prop.kind === 'booth' && w >= 2 && h >= 2) return 'boothBig';
  if (prop.kind === 'altar' && w >= 3) return 'altarBig';
  if (prop.kind === 'millstone' && w >= 2) return 'millstoneBig';
  if (prop.kind === 'sacks' && w >= 2) return 'sacksWide';
  if (prop.kind === 'bench' && w >= 2) return 'benchWide';
  if (prop.kind === 'rug') return 'rug';
  if (prop.kind === 'bedClinic') return 'bedClinic';
  return prop.kind;
}

/**
 * @param {CanvasRenderingContext2D} ctx @param {FarmProp} prop
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B/C bundle — the
 *   rock / beacon / ghostCap kinds draw their painted cells, and the Q-167 `foliage` sheet supplies
 *   the 32x32 tree variants + 16x16 stump; anything missing keeps the procedural art below
 */
function paintProp(ctx, prop, atlases = null) {
  ctx.save();
  ctx.translate(prop.tx * SIM_TILE, prop.ty * SIM_TILE);
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  const x = 0;
  const y = 0;
  // Hit wobble: the same 40 ms flip the resource clumps use, driven by `prop.shakeTimer`
  // (HollowProp.update ticks it down; the axe and pickaxe set it on a hit - Q-166).
  const jitter = prop.shakeTimer > 0 ? (Math.floor(prop.shakeTimer / 40) % 2 === 0 ? 1 : -1) : 0;

  // Q-167/Q-168/Q-169 Stage C: `interiors.png` carries the single-tile furniture, station and
  // landmark prop cells (bed, table, counter, cabinet, bench, pew, altar, stove, furnace, anvil,
  // rack, press, planter, booth, jukebox, board, rope, window, millstone, sacks, ladder, waterwheel,
  // signpost, lamp, flower, moonBloom, fence, log, bin, nightstand, chair, plantPot, coatRack,
  // picture) and `interior_big.png` the multi-tile Cozy Pass cells (Farmhouse bedBig/tableBig/
  // windowWide/counterWide/rug plus Q-169's furnaceBig, pressBig, hearthBig, millstoneBig, boothBig,
  // bedClinic, counterLong, altarBig, sacksWide, anvilWide, rackWide, benchWide, windowChapel)
  // selected from the prop's footprint. A kind neither sheet carries (tree, rock, beacon, ghostCap,
  // chest, ...) falls through to its own branch below, and a missing sheet/cell keeps the
  // procedural stub.
  const propCellName = interiorPropCell(prop);
  const propCell = spriteFrame('interiors', propCellName) ?? spriteFrame('interior_big', propCellName);
  if (propCell && drawSpriteFrame(ctx, propCell, atlases, x + jitter, y)) {
    ctx.restore();
    return;
  }

  if (prop.kind === 'tree') {
    if (prop.fallen === true) {
      // Q-175: the Crash Site's Fallen Tree — a clearly uprooted horizontal trunk spanning the
      // west shoulder onto the road edge, anchored so its roots sit on the tree tile and its torn
      // end reaches toward Vance/road. Distinct from the upright firebreak trees around it.
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.fillRect(x - 4 + jitter, y + 11, 36, 6);
      const fallenSprite = spriteFrame('foliage', 'fallenTree');
      if (!fallenSprite || !drawSpriteFrame(ctx, fallenSprite, atlases, x + jitter, y - 14)) {
        ctx.fillStyle = '#6a4a2c';
        ctx.fillRect(x + 1 + jitter, y - 4, 6, 8);
        ctx.fillRect(x - 2 + jitter, y, 5, 4);
        ctx.fillStyle = '#8a643c';
        ctx.fillRect(x + 2 + jitter, y - 2, 28, 10);
        ctx.fillStyle = '#b08a5c';
        ctx.fillRect(x + 2 + jitter, y - 3, 27, 2);
        ctx.fillStyle = '#5a3f28';
        ctx.fillRect(x + 2 + jitter, y + 6, 28, 2);
        ctx.fillStyle = '#3f2a1a';
        ctx.fillRect(x + 14 + jitter, y + 1, 3, 3);
        ctx.fillStyle = '#e0be86';
        ctx.fillRect(x + 28 + jitter, y - 1, 3, 8);
        ctx.fillRect(x + 20 + jitter, y - 8, 2, 6);
        ctx.fillStyle = '#b08a5c';
        ctx.fillRect(x + 11 + jitter, y - 6, 2, 5);
        ctx.fillStyle = '#5f7d4a';
        ctx.fillRect(x + 4 + jitter, y + 6, 4, 2);
      }
    } else if (prop.stump === true) {
      // Q-166/Q-167: a felled scenery tree's stump - a short trunk with a pale cut face. Stage C
      // draws the painted 16x16 `foliage/stump` cell over the shadow; the procedural stub stays.
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x - 1, y + 12, 18, 4);
      const stumpSprite = spriteFrame('foliage', 'stump');
      if (!stumpSprite || !drawSpriteFrame(ctx, stumpSprite, atlases, x + jitter, y)) {
        ctx.fillStyle = COLORS.trunk;
        ctx.fillRect(x + 5 + jitter, y + 5, 7, 10);
        ctx.fillStyle = COLORS.canopy[prop.variant];
        ctx.fillRect(x + 6 + jitter, y + 4, 5, 3);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + 6 + jitter, y + 4, 5, 1);
      }
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x - 3, y + 12, 22, 5);
      // Stage C (Q-167): the 32x32 `foliage/tree0..2` cells match `prop.variant` 0..2. The frame is
      // 2 tiles wide/tall in art px, anchored bottom-centre on the tile (dx = -8, dy = -16) so the
      // trunk base rests where the procedural tree's did and the canopy overhangs upward. The
      // prop's collision box and `sortDepth` are unchanged.
      const variant = ((Math.trunc(prop.variant ?? 0) % 3) + 3) % 3;
      const treeSprite = spriteFrame('foliage', `tree${variant}`);
      if (!treeSprite || !drawSpriteFrame(ctx, treeSprite, atlases, x - 8 + jitter, y - 16)) {
        ctx.fillStyle = COLORS.trunk;
        ctx.fillRect(x + 6 + jitter, y - 6, 4, 20);
        ctx.fillStyle = COLORS.canopy[prop.variant];
        ctx.fillRect(x - 2 + jitter, y - 22, 20, 18);
        ctx.fillStyle = COLORS.canopy[(prop.variant + 1) % 3];
        ctx.fillRect(x + 1 + jitter, y - 26, 14, 8);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x - 2 + jitter, y - 22, 20, 2);
      }
    }
  } else if (prop.kind === 'rock') {
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(x + 2, y + 11, 12, 3);
    // Stage B: the painted stone cell replaces the procedural rock when the bundle carries it.
    const sprite = spriteFrame('props_buildings', 'stone');
    if (!sprite || !drawSpriteFrame(ctx, sprite, atlases, x + jitter, y)) {
      ctx.fillStyle = COLORS.rock;
      ctx.fillRect(x + 3 + jitter, y + 3, 10, 9);
      ctx.fillRect(x + 5 + jitter, y, 6, 4);
      ctx.fillStyle = COLORS.rockHi;
      ctx.fillRect(x + 5 + jitter, y + 1, 4, 2);
    }
  } else if (prop.kind === 'harvestTable') {
    // M20 (Q-198): the Sunday Harvest Table — a trestle table with a gingham cloth, a basket of
    // produce, a loaf and a little lantern at one corner.
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(x - 1, y + 12, 18, 4);
    ctx.fillStyle = '#6a4a2c';
    ctx.fillRect(x + 2, y + 6, 2, 8); ctx.fillRect(x + 12, y + 6, 2, 8);
    ctx.fillRect(x + 4, y + 7, 1, 6); ctx.fillRect(x + 11, y + 7, 1, 6);
    ctx.fillStyle = '#8a643c';
    ctx.fillRect(x - 1, y + 2, 18, 5);
    ctx.fillStyle = '#b08a5c';
    ctx.fillRect(x - 1, y + 2, 18, 1);
    ctx.fillStyle = '#c94f4f';
    ctx.fillRect(x, y + 5, 16, 4);
    ctx.fillStyle = '#f4efe2';
    ctx.fillRect(x + 2, y + 6, 2, 2); ctx.fillRect(x + 6, y + 6, 2, 2); ctx.fillRect(x + 10, y + 6, 2, 2); ctx.fillRect(x + 14, y + 6, 1, 2);
    ctx.fillRect(x + 4, y + 5, 2, 1); ctx.fillRect(x + 8, y + 5, 2, 1); ctx.fillRect(x + 12, y + 5, 2, 1);
    ctx.fillStyle = '#a37a45';
    ctx.fillRect(x + 2, y - 2, 7, 4);
    ctx.fillStyle = '#7d5a33';
    ctx.fillRect(x + 2, y, 7, 1);
    ctx.fillStyle = '#e8a33c';
    ctx.fillRect(x + 3, y - 3, 2, 2);
    ctx.fillStyle = '#c94f4f';
    ctx.fillRect(x + 5, y - 3, 2, 2);
    ctx.fillStyle = '#7fc46a';
    ctx.fillRect(x + 7, y - 4, 1, 3);
    ctx.fillStyle = '#d9b552';
    ctx.fillRect(x + 9, y - 2, 3, 2);
    ctx.fillStyle = '#ffd27a';
    ctx.fillRect(x + 13, y - 2, 2, 3);
  } else if (prop.kind === 'scarecrow') {
    // M19 (Q-197): a real Scarecrow Night guardian — the harmless straw man on a post. The
    // disguised Scarecrow Mimic copies this silhouette (paintScarecrowFigure); only a mimic's head
    // ever turns toward the farmer with red eye-lights.
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(x + 1, y + 13, 14, 3);
    ctx.fillStyle = '#5a4028';
    ctx.fillRect(x + 7, y - 6, 2, 22);
    ctx.fillRect(x - 1, y + 1, 18, 2);
    ctx.fillStyle = '#d9b552';
    ctx.fillRect(x - 4, y, 4, 2); ctx.fillRect(x + 16, y, 3, 2);
    ctx.fillRect(x - 4, y + 2, 2, 3); ctx.fillRect(x + 17, y + 2, 2, 3);
    ctx.fillRect(x + 5, y - 4, 6, 2);
    ctx.fillStyle = '#6b5a45';
    ctx.fillRect(x + 3, y - 2, 10, 10);
    ctx.fillStyle = '#7d6a52';
    ctx.fillRect(x + 4, y, 8, 2);
    ctx.fillStyle = '#8a7a60';
    ctx.fillRect(x + 9, y + 2, 3, 3);
    ctx.fillStyle = '#4a3d2e';
    ctx.fillRect(x + 3, y + 6, 10, 1);
    ctx.fillStyle = '#d9b552';
    for (let i = 4; i <= 12; i += 2) ctx.fillRect(x + i, y + 8, 1, 2);
    ctx.fillStyle = '#b89b6a';
    ctx.fillRect(x + 5, y - 11, 6, 7);
    ctx.fillStyle = '#3a2e20';
    ctx.fillRect(x + 6, y - 9, 1, 2); ctx.fillRect(x + 9, y - 9, 1, 2);
    ctx.fillRect(x + 7, y - 5, 2, 1);
    ctx.fillStyle = '#4a3a2a';
    ctx.fillRect(x + 2, y - 12, 12, 2);
    ctx.fillStyle = '#5c4a36';
    ctx.fillRect(x + 5, y - 16, 6, 4);
    ctx.fillStyle = '#d9b552';
    ctx.fillRect(x + 5, y - 12, 6, 1);
  } else if (prop.kind === 'beacon') {
    // Milestone 5: the beacon cairn — a stone stack with a cold crown until `lit` (the shell
    // flips it in `applyBeaconRelight`; the registry light does the darkness carve-out).
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x - 1, y + 12, 18, 4);
    // Stage B: the unlit / lit cairn cell replaces the procedural stack; the lit cell's warm crown
    // stands in for the procedural glow — the darkness carve-out is the registry light's job either
    // way, so nothing gameplay-visible rides on which art is loaded.
    const sprite = spriteFrame('props_buildings', prop.lit === true ? 'beaconLit' : 'beacon');
    if (!sprite || !drawSpriteFrame(ctx, sprite, atlases, x, y)) {
      ctx.fillStyle = '#5a5650';
      ctx.fillRect(x + 2, y + 6, 12, 8);
      ctx.fillStyle = '#6e6a63';
      ctx.fillRect(x + 4, y + 1, 8, 6);
      ctx.fillStyle = '#4a463f';
      ctx.fillRect(x + 6, y - 3, 4, 5);
      if (prop.lit === true) {
        ctx.fillStyle = 'rgba(247,210,79,0.22)';
        ctx.fillRect(x, y - 14, 16, 16);
        ctx.fillStyle = '#f2a33c';
        ctx.fillRect(x + 5, y - 9, 6, 7);
        ctx.fillStyle = '#f7d24f';
        ctx.fillRect(x + 6, y - 7, 4, 5);
      }
    }
  } else if (prop.kind === 'ghostCap') {
    // Milestone 5: the night forage — pale caps with a cold sheen, night-fruiting.
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x + 2, y + 12, 12, 3);
    // Stage B: the painted cap cluster replaces the procedural caps when the bundle carries it.
    const sprite = spriteFrame('props_buildings', 'ghostCap');
    if (!sprite || !drawSpriteFrame(ctx, sprite, atlases, x, y)) {
      ctx.fillStyle = '#c9ccd2';
      ctx.fillRect(x + 4, y + 6, 3, 7);
      ctx.fillRect(x + 10, y + 8, 3, 5);
      ctx.fillStyle = '#e9edf2';
      ctx.fillRect(x + 2, y + 3, 7, 4);
      ctx.fillRect(x + 8, y + 5, 6, 4);
      ctx.fillStyle = 'rgba(159,204,255,0.35)';
      ctx.fillRect(x + 3, y + 2, 5, 1);
      ctx.fillRect(x + 9, y + 4, 4, 1);
    }
  } else if (prop.kind === 'standingStone') {
    // Milestone 8: the Stone Circle's mossy standing stones (variant picks the granite tone).
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 1, y + 12, 14, 3);
    ctx.fillStyle = ['#8a8d8c', '#7d8280', '#93958f'][(prop.variant ?? 0) % 3];
    ctx.fillRect(x + 4, y - 4, 8, 18);
    ctx.fillStyle = '#6c716f';
    ctx.fillRect(x + 4, y + 6, 8, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(x + 4, y - 4, 2, 18);
    ctx.fillStyle = '#4f7a3c';
    ctx.fillRect(x + 4, y + 12, 8, 2);
  } else if (prop.kind === 'mineArch') {
    // Milestone 8: the Mine Entrance Arch — two timber posts and a lintel over a dark mouth.
    ctx.fillStyle = '#1b1410';
    ctx.fillRect(x + 3, y + 4, 10, 12);
    ctx.fillStyle = '#6a4a2a';
    ctx.fillRect(x + 1, y + 2, 3, 14);
    ctx.fillRect(x + 12, y + 2, 3, 14);
    ctx.fillStyle = '#7d5a33';
    ctx.fillRect(x, y, 16, 4);
    ctx.fillStyle = '#9a7645';
    ctx.fillRect(x, y, 16, 1);
  } else if (prop.kind === 'bottleTree') {
    // Milestone 8: the Bottle Tree — a dead trunk hung with coloured bottles.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x - 2, y + 12, 20, 4);
    ctx.fillStyle = '#5a4632';
    ctx.fillRect(x + 7, y - 6, 3, 20);
    ctx.fillRect(x + 3, y - 2, 10, 2);
    ctx.fillRect(x + 4, y - 8, 8, 2);
    const bottleColors = ['#7fc4d8', '#e8c56a', '#b06a4a', '#9ad07a', '#d8d0e0'];
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = bottleColors[(i + (prop.variant ?? 0)) % bottleColors.length];
      ctx.fillRect(x + 2 + i * 3, y - 1 - (i % 2) * 3, 2, 4);
    }
    ctx.fillStyle = '#6d8a4a';
    ctx.fillRect(x + 4, y - 14, 8, 4);
  } else if (prop.kind === 'carWreck') {
    // Milestone 8: the Car Graveyard — a rusted car body half sunk in the grass.
    const bodyColors = ['#8a5a3c', '#6d6a58', '#7d4a3a'];
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x - 1, y + 11, 20, 4);
    ctx.fillStyle = bodyColors[(prop.variant ?? 0) % 3];
    ctx.fillRect(x - 2, y + 2, 20, 9);
    ctx.fillRect(x + 2, y - 2, 11, 6);
    ctx.fillStyle = '#3a3d3a';
    ctx.fillRect(x + 3, y - 1, 4, 4);
    ctx.fillRect(x + 8, y - 1, 4, 4);
    ctx.fillStyle = '#2a2622';
    ctx.fillRect(x + 1, y + 10, 4, 4);
    ctx.fillRect(x + 13, y + 10, 4, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(x - 2, y + 2, 20, 1);
  } else if (prop.kind === 'signpost') {
    // Milestone 9: a carved timber signpost — post and two boards pointing opposite ways.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 4, y + 14, 8, 2);
    ctx.fillStyle = '#5a3f28';
    ctx.fillRect(x + 7, y + 3, 2, 12);
    ctx.fillStyle = '#8a643c';
    ctx.fillRect(x + 2, y + 2, 11, 3);
    ctx.fillRect(x + 3, y + 6, 10, 3);
    ctx.fillStyle = '#c9a36a';
    ctx.fillRect(x + 11, y + 2, 3, 1);
    ctx.fillRect(x + 4, y + 7, 2, 1);
  } else if (prop.kind === 'lamp') {
    // A wrought-iron lamp post with a warm glass lantern (the town streetlamp and the Old Mill
    // yard lamp): foot, post, capped housing and lit panes.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x + 4, y + 14, 8, 2);
    ctx.fillStyle = '#2c2a26';
    ctx.fillRect(x + 3, y + 13, 10, 2);
    ctx.fillRect(x + 7, y + 6, 2, 8);
    ctx.fillRect(x + 5, y - 1, 6, 1);
    ctx.fillStyle = '#3a3732';
    ctx.fillRect(x + 4, y + 1, 8, 6);
    ctx.fillRect(x + 5, y, 6, 1);
    ctx.fillStyle = '#f7d24f';
    ctx.fillRect(x + 5, y + 2, 6, 4);
    ctx.fillStyle = '#fff3c4';
    ctx.fillRect(x + 6, y + 2, 2, 2);
  } else if (prop.kind === 'waterwheel') {
    // The Old Mill's timber waterwheel — a dark rim with pale paddle edges, a water-filled well,
    // cross-spokes and a brass hub.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y + 14, 16, 2);
    ctx.fillStyle = '#4a3620';
    ctx.fillRect(x + 4, y, 8, 14);
    ctx.fillRect(x + 2, y + 3, 12, 9);
    ctx.fillStyle = '#8a6a3c';
    ctx.fillRect(x + 4, y + 1, 8, 1);
    ctx.fillRect(x + 3, y + 3, 1, 9);
    ctx.fillStyle = '#2f3f44';
    ctx.fillRect(x + 6, y + 4, 4, 7);
    ctx.fillStyle = '#6f5634';
    ctx.fillRect(x + 7, y + 2, 2, 11);
    ctx.fillRect(x + 4, y + 6, 8, 2);
    ctx.fillStyle = '#c9a36a';
    ctx.fillRect(x + 6, y + 5, 4, 4);
    ctx.fillStyle = '#3a2c1a';
    ctx.fillRect(x + 7, y + 6, 2, 2);
  } else if (prop.kind === 'bed' || prop.kind === 'bedClinic') {
    // A wooden bed: headboard, white pillow and a coloured blanket (variant picks the colour). The
    // Clinic cot (Q-169) shares this stub when the atlas bundle is missing.
    const blanket = ['#7a4a3a', '#4a6a8a', '#8a6a2a'][(prop.variant ?? 0) % 3];
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 13, 14, 2);
    ctx.fillStyle = '#5a3f28';
    ctx.fillRect(x + 2, y + 2, 12, 11);
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(x + 2, y + 2, 12, 2);
    ctx.fillStyle = '#e8e0d0';
    ctx.fillRect(x + 3, y + 4, 4, 3);
    ctx.fillStyle = blanket;
    ctx.fillRect(x + 7, y + 4, 6, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 7, y + 4, 6, 1);
  } else if (prop.kind === 'table') {
    // A plain wooden table: top slab, apron and two legs.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 13, 14, 2);
    ctx.fillStyle = '#8a6a42';
    ctx.fillRect(x + 1, y + 4, 14, 4);
    ctx.fillStyle = '#a8845a';
    ctx.fillRect(x + 1, y + 4, 14, 1);
    ctx.fillStyle = '#5f452a';
    ctx.fillRect(x + 2, y + 8, 2, 6);
    ctx.fillRect(x + 12, y + 8, 2, 6);
    ctx.fillRect(x + 3, y + 8, 10, 1);
  } else if (prop.kind === 'counter') {
    // A shop counter: pale top and a panelled wooden front.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x, y + 13, 16, 2);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(x + 1, y + 3, 14, 11);
    ctx.fillStyle = '#a8845a';
    ctx.fillRect(x + 1, y + 2, 14, 3);
    ctx.fillStyle = '#5a3c22';
    ctx.fillRect(x + 3, y + 6, 4, 6);
    ctx.fillRect(x + 9, y + 6, 4, 6);
    ctx.fillStyle = '#c9a36a';
    ctx.fillRect(x + 7, y + 8, 2, 2);
  } else if (prop.kind === 'cabinet') {
    // A tall wooden cupboard with two panelled doors and brass knobs.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 13, 14, 2);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(x + 2, y + 1, 12, 13);
    ctx.fillStyle = '#8a643c';
    ctx.fillRect(x + 3, y + 2, 10, 2);
    ctx.fillStyle = '#5a3c22';
    ctx.fillRect(x + 4, y + 5, 3, 7);
    ctx.fillRect(x + 9, y + 5, 3, 7);
    ctx.fillStyle = '#e8c56a';
    ctx.fillRect(x + 7, y + 8, 1, 2);
    ctx.fillRect(x + 8, y + 8, 1, 2);
  } else if (prop.kind === 'bench') {
    // A backless wooden bench on two legs.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 13, 14, 2);
    ctx.fillStyle = '#8a643c';
    ctx.fillRect(x + 1, y + 4, 14, 3);
    ctx.fillRect(x + 1, y + 7, 14, 1);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(x + 2, y + 7, 2, 5);
    ctx.fillRect(x + 12, y + 7, 2, 5);
    ctx.fillRect(x + 5, y + 8, 6, 2);
  } else if (prop.kind === 'pew') {
    // A church pew: tall backrest, seat and two panelled ends.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 13, 14, 2);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(x + 2, y + 2, 12, 11);
    ctx.fillStyle = '#8a643c';
    ctx.fillRect(x + 3, y + 3, 10, 4);
    ctx.fillRect(x + 3, y + 8, 10, 2);
    ctx.fillStyle = '#4a3320';
    ctx.fillRect(x + 3, y + 10, 10, 2);
    ctx.fillStyle = '#c9a36a';
    ctx.fillRect(x + 2, y + 2, 1, 11);
    ctx.fillRect(x + 13, y + 2, 1, 11);
  } else if (prop.kind === 'altar') {
    // A stone altar draped with a white cloth and a single lit candle.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 14, 14, 2);
    ctx.fillStyle = '#9a9790';
    ctx.fillRect(x + 2, y + 6, 12, 9);
    ctx.fillStyle = '#eae4d6';
    ctx.fillRect(x + 1, y + 5, 14, 4);
    ctx.fillRect(x + 3, y + 9, 4, 4);
    ctx.fillStyle = '#c9bfae';
    ctx.fillRect(x + 1, y + 8, 14, 1);
    ctx.fillStyle = '#f0e6d6';
    ctx.fillRect(x + 11, y + 3, 2, 2);
    ctx.fillStyle = '#f7d24f';
    ctx.fillRect(x + 11, y + 1, 2, 2);
  } else if (prop.kind === 'stove') {
    // A pot-bellied iron stove: body, stovepipe and a warm grate.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 1, y + 14, 14, 2);
    ctx.fillStyle = '#3a3732';
    ctx.fillRect(x + 3, y + 5, 10, 9);
    ctx.fillRect(x + 5, y + 3, 6, 2);
    ctx.fillRect(x + 10, y, 2, 4);
    ctx.fillStyle = '#55504a';
    ctx.fillRect(x + 4, y + 6, 8, 1);
    ctx.fillStyle = '#e8913a';
    ctx.fillRect(x + 6, y + 9, 4, 3);
    ctx.fillStyle = '#f7d24f';
    ctx.fillRect(x + 7, y + 10, 2, 1);
  } else if (prop.kind === 'furnace') {
    // The forge's stone furnace: grey blocks around a glowing mouth.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y + 14, 16, 2);
    ctx.fillStyle = '#6e6a63';
    ctx.fillRect(x + 1, y + 2, 14, 12);
    ctx.fillStyle = '#8a857c';
    ctx.fillRect(x + 1, y + 2, 14, 2);
    ctx.fillStyle = '#2a1a12';
    ctx.fillRect(x + 4, y + 6, 8, 7);
    ctx.fillStyle = '#e8913a';
    ctx.fillRect(x + 5, y + 9, 6, 3);
    ctx.fillStyle = '#f7d24f';
    ctx.fillRect(x + 6, y + 10, 4, 2);
  } else if (prop.kind === 'anvil') {
    // An iron anvil on an oak stump.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 2, y + 14, 12, 2);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(x + 4, y + 9, 8, 5);
    ctx.fillStyle = '#3a3d40';
    ctx.fillRect(x + 2, y + 4, 12, 4);
    ctx.fillRect(x + 1, y + 4, 2, 2);
    ctx.fillRect(x + 6, y + 8, 4, 2);
    ctx.fillStyle = '#777c80';
    ctx.fillRect(x + 3, y + 4, 9, 1);
  } else if (prop.kind === 'rack') {
    // A weapon rack: two uprights, two rails and a rusted blade.
    ctx.fillStyle = '#5a3f28';
    ctx.fillRect(x + 3, y + 2, 2, 12);
    ctx.fillRect(x + 11, y + 2, 2, 12);
    ctx.fillStyle = '#7a5a3a';
    ctx.fillRect(x + 3, y + 4, 10, 1);
    ctx.fillRect(x + 3, y + 11, 10, 1);
    ctx.fillStyle = '#9a9a94';
    ctx.fillRect(x + 7, y + 3, 1, 10);
    ctx.fillStyle = '#b07a4a';
    ctx.fillRect(x + 6, y + 5, 3, 1);
  } else if (prop.kind === 'press') {
    // The apothecary's oil press: a timber frame with a screw and a drip spout.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 14, 14, 2);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(x + 3, y + 2, 2, 12);
    ctx.fillRect(x + 11, y + 2, 2, 12);
    ctx.fillRect(x + 3, y + 2, 10, 2);
    ctx.fillStyle = '#8a643c';
    ctx.fillRect(x + 4, y + 8, 8, 3);
    ctx.fillStyle = '#55504a';
    ctx.fillRect(x + 7, y + 4, 2, 4);
    ctx.fillStyle = '#7a9a5a';
    ctx.fillRect(x + 10, y + 11, 2, 2);
  } else if (prop.kind === 'planter') {
    // A raised planter box: timber sides, dark soil and green growth.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 13, 14, 2);
    ctx.fillStyle = '#7a5634';
    ctx.fillRect(x + 1, y + 6, 14, 7);
    ctx.fillStyle = '#a8845a';
    ctx.fillRect(x + 1, y + 6, 14, 1);
    ctx.fillStyle = '#4a3a26';
    ctx.fillRect(x + 2, y + 7, 12, 2);
    ctx.fillStyle = '#4f8a3c';
    ctx.fillRect(x + 3, y + 2, 3, 5);
    ctx.fillRect(x + 7, y + 1, 3, 6);
    ctx.fillRect(x + 11, y + 3, 3, 4);
    ctx.fillStyle = '#7fc44f';
    ctx.fillRect(x + 4, y + 2, 1, 3);
    ctx.fillRect(x + 8, y + 1, 1, 3);
    ctx.fillRect(x + 12, y + 3, 1, 2);
  } else if (prop.kind === 'booth') {
    // A diner booth: red vinyl seat and backrest on a dark base.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 14, 14, 2);
    ctx.fillStyle = '#7a3a32';
    ctx.fillRect(x + 2, y + 2, 12, 7);
    ctx.fillStyle = '#a44a40';
    ctx.fillRect(x + 3, y + 3, 10, 4);
    ctx.fillStyle = '#5a2a24';
    ctx.fillRect(x + 2, y + 9, 12, 2);
    ctx.fillStyle = '#8a443a';
    ctx.fillRect(x + 1, y + 11, 14, 3);
    ctx.fillStyle = '#3a2a26';
    ctx.fillRect(x + 2, y + 13, 2, 2);
    ctx.fillRect(x + 12, y + 13, 2, 2);
  } else if (prop.kind === 'jukebox') {
    // The jukebox: a lit arch of warm colours over a dark cabinet.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 2, y + 14, 12, 2);
    ctx.fillStyle = '#5a3a26';
    ctx.fillRect(x + 3, y + 3, 10, 11);
    ctx.fillStyle = '#d8a84a';
    ctx.fillRect(x + 4, y + 1, 8, 2);
    ctx.fillStyle = '#e86a4a';
    ctx.fillRect(x + 5, y + 4, 6, 2);
    ctx.fillStyle = '#6fb7d8';
    ctx.fillRect(x + 5, y + 7, 6, 2);
    ctx.fillStyle = '#2a2622';
    ctx.fillRect(x + 5, y + 10, 6, 3);
  } else if (prop.kind === 'board') {
    // The notice board: timber frame, cork and pinned notices.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 13, 14, 2);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(x + 2, y + 2, 12, 11);
    ctx.fillStyle = '#c9a878';
    ctx.fillRect(x + 3, y + 3, 10, 8);
    ctx.fillStyle = '#f0e6d6';
    ctx.fillRect(x + 4, y + 4, 3, 3);
    ctx.fillRect(x + 9, y + 4, 3, 2);
    ctx.fillRect(x + 5, y + 8, 4, 2);
    ctx.fillStyle = '#e8c56a';
    ctx.fillRect(x + 8, y + 7, 3, 3);
  } else if (prop.kind === 'rope') {
    // The bell rope: a cord hanging from a ceiling ring, knotted at the end.
    ctx.fillStyle = '#5a4a36';
    ctx.fillRect(x + 7, y, 2, 14);
    ctx.fillStyle = '#8a745a';
    ctx.fillRect(x + 7, y, 1, 14);
    ctx.fillStyle = '#c9a36a';
    ctx.fillRect(x + 6, y, 4, 2);
    ctx.fillRect(x + 7, y + 12, 2, 3);
    ctx.fillRect(x + 5, y + 14, 6, 1);
  } else if (prop.kind === 'chest') {
    // A wooden storage chest with iron bands and a brass clasp.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 14, 14, 2);
    ctx.fillStyle = '#7a5634';
    ctx.fillRect(x + 1, y + 5, 14, 9);
    ctx.fillStyle = '#9a7044';
    ctx.fillRect(x + 1, y + 4, 14, 3);
    ctx.fillStyle = '#55504a';
    ctx.fillRect(x + 3, y + 4, 1, 10);
    ctx.fillRect(x + 12, y + 4, 1, 10);
    ctx.fillStyle = '#e8c56a';
    ctx.fillRect(x + 7, y + 7, 2, 3);
  } else if (prop.kind === 'window') {
    // An interior window: timber frame, dark panes, a cross bar and a pale sill.
    ctx.fillStyle = '#5a3f28';
    ctx.fillRect(x + 1, y + 2, 14, 10);
    ctx.fillStyle = '#3a4a52';
    ctx.fillRect(x + 2, y + 3, 12, 7);
    ctx.fillStyle = '#5a3f28';
    ctx.fillRect(x + 7, y + 3, 2, 7);
    ctx.fillRect(x + 2, y + 6, 12, 1);
    ctx.fillStyle = '#8a643c';
    ctx.fillRect(x, y + 12, 16, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(x + 3, y + 4, 3, 1);
  } else if (prop.kind === 'millstone') {
    // The millstone: a round grey stone with a dark eye and worn furrows.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x + 1, y + 14, 14, 2);
    ctx.fillStyle = '#8a8780';
    ctx.fillRect(x + 4, y + 1, 8, 13);
    ctx.fillRect(x + 2, y + 3, 12, 9);
    ctx.fillStyle = '#a9a59c';
    ctx.fillRect(x + 4, y + 2, 8, 1);
    ctx.fillRect(x + 2, y + 4, 1, 7);
    ctx.fillStyle = '#3a3834';
    ctx.fillRect(x + 7, y + 7, 2, 2);
    ctx.fillStyle = '#6e6b64';
    ctx.fillRect(x + 5, y + 11, 6, 1);
  } else if (prop.kind === 'sacks') {
    // Stacked flour sacks: pale burlap with a tied neck.
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(x + 1, y + 14, 14, 2);
    ctx.fillStyle = '#c9b88a';
    ctx.fillRect(x + 2, y + 5, 12, 9);
    ctx.fillStyle = '#dcd0a8';
    ctx.fillRect(x + 4, y + 2, 8, 4);
    ctx.fillStyle = '#8a7a54';
    ctx.fillRect(x + 6, y + 1, 4, 2);
    ctx.fillRect(x + 3, y + 9, 10, 1);
    ctx.fillStyle = '#e8dcc0';
    ctx.fillRect(x + 5, y + 6, 3, 2);
  } else if (prop.kind === 'ladder') {
    // A loft ladder leaning on the wall.
    ctx.fillStyle = '#5a3f28';
    ctx.fillRect(x + 4, y, 2, 15);
    ctx.fillRect(x + 10, y, 2, 15);
    ctx.fillStyle = '#8a643c';
    for (let r = 2; r < 14; r += 3) ctx.fillRect(x + 5, y + r, 6, 1);
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x + 2, y + 12, 12, 3);
    ctx.fillStyle = '#3d7a34';
    ctx.fillRect(x + 2, y + 4, 12, 9);
    ctx.fillStyle = '#e8d24f';
    ctx.fillRect(x + 5, y + 6, 2, 2);
    ctx.fillRect(x + 10, y + 9, 2, 2);
  }

  ctx.restore();
}

/**
 * Placeholder art for a resource clump: a rock sized to the clump's own tile footprint
 * (`width`x`height` tiles, {@link ResourceClump#getBoundingBox} measured in ART tiles), jittering
 * while `shakeTimer` runs — the state `ResourceClump.performToolAction` writes on a hit (500 for a
 * mine rock, overwritten to 100 when it survives; L223/L248) and {@link ResourceClump#tickUpdate}
 * counts down in milliseconds. The source draws these from sprite sheets (`loadSprite`/`draw`,
 * L458-479 — unported); this is the demo's translation of that, behind the painters' SIM -> ART
 * wrapper like every other painter. The boulder (672) is darker than the mine rocks so the two read
 * differently at a glance — the source tells them apart by sprite, not colour.
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('../../../js/terrain/ResourceClump.js').ResourceClump} clump
 */
function paintResourceClump(ctx, clump) {
  ctx.save();
  ctx.translate(clump.tile.x * SIM_TILE, clump.tile.y * SIM_TILE);
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  const x = 0;
  const y = 0;
  const w = clump.width * ART_TILE;
  const h = clump.height * ART_TILE;
  // The wobble: flip the offset every 40 ms of the shake timer. The sprite shake is unported and
  // this is the demo's stand-in for it — state in, pixels out, nothing the port reads.
  const jitter = clump.shakeTimer > 0 ? (Math.floor(clump.shakeTimer / 40) % 2 === 0 ? 1 : -1) : 0;

  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(x + 1, y + h - 3, w - 2, 3);
  ctx.fillStyle = clump.parentSheetIndex === BOULDER_INDEX ? '#6e6c68' : COLORS.rock;
  ctx.fillRect(x + 1 + jitter, y + 2, w - 2, h - 4);
  ctx.fillStyle = COLORS.rockHi;
  ctx.fillRect(x + 3 + jitter, y + 3, Math.max(3, w - 9), 3);
  // A seam across the middle of the 2x2 boulder, so its four tiles read as one rock.
  if (clump.parentSheetIndex === BOULDER_INDEX) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x + 1 + jitter, y + ART_TILE - 1, w - 2, 2);
    ctx.fillRect(x + ART_TILE - 1 + jitter, y + 2, 2, h - 4);
  }

  ctx.restore();
}

/**
 * Placeholder art for a stone `Object`: the same rock the scatter loop draws as a `FarmProp`,
 * keyed off the real object's `tx`/`ty` (mirroring `tileLocation`, Object.js L123-127) and
 * jittering off `shakeTimer` — the stone arm of `Pickaxe.doFunction` writes 200 (Pickaxe.cs
 * L141) and `Object.performToolAction`'s own arm writes 100 (Object.cs L1135), both counted down
 * by the demo's `updateObjects` tick. Unported in the source too: `Object.draw` is sprite work.
 *
 * Milestone 6 Stage B: with the bundle loaded the painted stone cell replaces the procedural rock
 * (the shake jitter still offsets the sprite with the body it replaces). `atlases` null keeps the
 * Stage A stub (the tests).
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('../../../js/objects/Object.js').Object} object
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B bundle
 */
function paintStoneObject(ctx, object, atlases = null) {
  ctx.save();
  ctx.translate(object.tx * SIM_TILE, object.ty * SIM_TILE);
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  const x = 0;
  const y = 0;
  const jitter = object.shakeTimer > 0 ? (Math.floor(object.shakeTimer / 40) % 2 === 0 ? 1 : -1) : 0;

  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x + 2, y + 11, 12, 3);
  const sprite = spriteFrame('props_buildings', 'stone');
  if (!sprite || !drawSpriteFrame(ctx, sprite, atlases, x + jitter, y)) {
    ctx.fillStyle = COLORS.rock;
    ctx.fillRect(x + 3 + jitter, y + 3, 10, 9);
    ctx.fillRect(x + 5 + jitter, y, 6, 4);
    ctx.fillStyle = COLORS.rockHi;
    ctx.fillRect(x + 5 + jitter, y + 1, 4, 2);
  }

  ctx.restore();
}

/**
 * Placeholder art for the chest: a wooden box whose lid opens and closes. The source draws this from
 * sprite frames — 501 closed through 503 open for a placed chest (Chest.cs L40-42) — and this is the
 * demo's translation of those frames: read `currentLidFrame` and paint a lid accordingly. Everything
 * demo's translation of those frames: read `currentLidFrame` and paint a lid accordingly. Behind the
 * painters' SIM -> ART wrapper, like the rest — no camera maths here.
 * Milestone 6 Stage B: with the bundle loaded the chest / chest-open cell replaces the procedural
 * box — `currentLidFrame` still picks which cell paints, and the shadow stays. `atlases` null keeps
 * the Stage A stub (the tests).
 * @param {CanvasRenderingContext2D} ctx @param {import('../../../js/objects/Chest.js').Chest} chest
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B bundle
 */
function paintChest(ctx, chest, atlases = null) {
  ctx.save();
  ctx.translate(chest.tx * SIM_TILE, chest.ty * SIM_TILE);
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  const x = 0;
  const y = 0;
  const open = chest.currentLidFrame > chest.startingLidFrame;

  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x + 2, y + 12, 12, 3);

  const sprite = spriteFrame('props_buildings', open ? 'chestOpen' : 'chest');
  if (sprite && drawSpriteFrame(ctx, sprite, atlases, x, y)) {
    ctx.restore();
    return;
  }

  // The body: the lower box, always present, with a dark rim where the lid seats.
  ctx.fillStyle = COLORS.chestBody;
  ctx.fillRect(x + 2, y + 5, 12, 9);
  ctx.fillStyle = COLORS.chestTrim;
  ctx.fillRect(x + 2, y + 5, 12, 1);

  if (open) {
    // The interior shows, and the lid is tipped back over the rear edge.
    ctx.fillStyle = COLORS.chestDark;
    ctx.fillRect(x + 3, y + 6, 10, 4);
    ctx.fillStyle = COLORS.chestLid;
    ctx.fillRect(x + 2, y - 1, 12, 5);
    ctx.fillStyle = COLORS.chestTrim;
    ctx.fillRect(x + 2, y + 3, 12, 1);
  } else {
    // Closed: the lid sits flat on the body.
    ctx.fillStyle = COLORS.chestLid;
    ctx.fillRect(x + 2, y + 1, 12, 5);
    ctx.fillStyle = COLORS.chestTrim;
    ctx.fillRect(x + 2, y + 5, 12, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(x + 3, y + 2, 10, 1);
  }

  ctx.restore();
}

/**
 * Paints the shipping bin from the ported state — no second animation. The lid's openness is read
 * straight off `ShippingBin.lid.currentParentTileIndex` over `animationLength - 1` (the ping-pong
 * frame the port moves, ShippingBin.cs L298-302 draws this same sprite), and the goods inside come
 * from the farm's shared bin inventory. `shouldDrawLid()` is the host's gate for the lid itself
 * (ShippingBin.cs L295, L298).
 * Milestone 6 Stage B: with the bundle loaded the bin cell replaces the procedural plank box,
 * stretched across the bin's own footprint (`tilesWide` tiles across — the cell is one 16x16 tile
 * and the bin is two). The lid animation and the goods read stay with the procedural art; the cell
 * is the closed look either way. `atlases` null keeps the Stage A stub (the tests).
 * @param {CanvasRenderingContext2D} ctx @param {import('../../../js/buildings/ShippingBin.js').ShippingBin} bin
 * @param {import('../../../js/objects/Inventory.js').Inventory} inventory the farm's `sharedShippingBin`
 * @param {Record<string, HTMLImageElement | null> | null} [atlases=null] the Stage B bundle
 */
function paintShippingBin(ctx, bin, inventory, atlases = null) {
  ctx.save();
  ctx.translate(bin.tileX * SIM_TILE, bin.tileY * SIM_TILE);
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  const x = 0;
  const y = 0;
  const w = bin.tilesWide * ART_TILE;
  const lid = bin.lid;
  const frame = lid ? lid.currentParentTileIndex : 0;
  const maxFrame = lid ? lid.animationLength - 1 : 12;
  const openAmount = maxFrame > 0 ? frame / maxFrame : 0; // 0 closed .. 1 fully open

  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x + 2, y + ART_TILE - 3, w - 4, 3);

  // Stage B: the cell covers the procedural body's footprint exactly (`bodyTop` down, plank width
  // across), nearest-neighbour stretched — placeholder art, state in / pixels out either way.
  const sprite = spriteFrame('props_buildings', 'bin');
  if (sprite && drawSpriteFrame(ctx, sprite, atlases, x + 1, y - 4, w - 2, ART_TILE + 4)) {
    ctx.restore();
    return;
  }

  // The body: a wooden box a little taller than the chest's, with plank seams.
  const bodyTop = y - 4;
  ctx.fillStyle = COLORS.binBody;
  ctx.fillRect(x + 1, bodyTop, w - 2, ART_TILE + 4);
  ctx.fillStyle = COLORS.binTrim;
  ctx.fillRect(x + 1, bodyTop, w - 2, 1);
  ctx.fillStyle = COLORS.binDark;
  ctx.fillRect(x + 1, bodyTop + 5, w - 2, 1);
  ctx.fillRect(x + 1, bodyTop + 10, w - 2, 1);

  // The mouth and its goods show only once the lid has lifted off the rim.
  if (openAmount > 0) {
    ctx.fillStyle = COLORS.binDark;
    ctx.fillRect(x + 2, bodyTop + 1, w - 4, 4);
    if ((inventory?.countItemStacks?.() ?? 0) > 0) {
      ctx.fillStyle = COLORS.binGoods;
      ctx.fillRect(x + 3, bodyTop + 2, w - 6, 2);
    }
  }

  // The lid, lifted by the same open amount: flat on the rim when closed, tipped over the back edge
  // when open. Drawn only when the ported gate says so.
  if (bin.shouldDrawLid()) {
    const lidY = bodyTop - Math.round(3 * openAmount);
    ctx.fillStyle = COLORS.binLid;
    ctx.fillRect(x + 1, lidY, w - 2, 4);
    ctx.fillStyle = COLORS.binTrim;
    ctx.fillRect(x + 1, lidY, w - 2, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(x + 2, lidY + 1, w - 4, 1);
  }

  ctx.restore();
}

/**
 * Procedural tree art, translated from the source's sprite draws ({@link Tree} —
 * StardewValley.TerrainFeatures/Tree.cs L1642-1712). The source draws three sprite regions — a
 * 16x16 seed/sprout/sapling and a 16x32 bush for stages below {@link TREE_STAGE} (L1656-1665), and a
 * large canopy plus a stump for stage 5+ (L1667-1706) — and this painter stands in for those frames
 * with geometric primitives. Everything is read off ported state (`growthStage`, `treeType`, `stump`,
 * `flipped`, `shakeRotation`, `alpha`, `hasMoss`, `fertilized`, `_leaves`); no pixels live in the sim.
 *
 * The wrapper anchors at the tile's top-left in sim px and scales up by `PIXEL_ZOOM`, so the art below
 * is in 16-px-tile units (one tile = 16x16 art px), matching the source's own 16-px sprite grid at
 * `scale = 4`. Shake rotates the canopy about its base ({@link Tree#shakeRotation}, StardewValley.TerrainFeatures/Tree.cs L1692),
 * `flipped` mirrors it horizontally (L1692), and `alpha` fades it (L1692 `Color.White * alpha`).
 * @param {CanvasRenderingContext2D} ctx @param {import('../../../js/terrain/Tree.js').Tree} tree
 */
function paintTree(ctx, tree) {
  const tile = tree.tile;
  if (!tile) return;
  ctx.save();
  ctx.translate(tile.x * SIM_TILE, tile.y * SIM_TILE);
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  // Art px relative to the tile's top-left; the tile itself is 16x16. y grows downward.
  const x = 0;
  const y = 0;

  // L1708-1711: falling leaves, drawn at their own world positions just above the tree's depth —
  // at every growth stage, as the source's leaf loop sits outside the stage branch. Painted after
  // the wrapper is restored, because `Leaf.position` is raw world sim px, not tile-relative art px.
  const paintLeaves = () => {
    for (const leaf of tree._leaves) {
      ctx.save();
      ctx.translate(leaf.position.x, leaf.position.y);
      ctx.rotate(leaf.rotation);
      ctx.fillStyle = leaf.type % 2 === 0 ? COLORS.canopy[0] : COLORS.canopy[1];
      ctx.fillRect(-2, -2, 4, 4); // the source's 8x8 leaf sprite at scale 4, halved for the demo
      ctx.restore();
    }
  };

  if (tree.growthStage < TREE_STAGE) {
    // L1656-1665: stages 0-2 are a 16x16 seed/sprout/sapling, stages 3-4 a 16x32 bush. A fertilized
    // tree takes the HotPink tint (L1665); shake rotates about the sprite's base centre.
    const bush = tree.growthStage >= BUSH_STAGE; // L1663: the 16x32 rect starts at stage 3
    const baseY = y + ART_TILE; // the sprite's origin sits at the tile's bottom edge (L1665)
    ctx.save();
    ctx.translate(x + ART_TILE / 2, baseY);
    if (tree.shakeRotation) ctx.rotate(tree.shakeRotation);
    if (tree.flipped) ctx.scale(-1, 1); // L1665: FlipHorizontally
    const leaf = tree.fertilized ? '#d46bb6' : COLORS.canopy[0]; // L1665: HotPink when fertilized
    if (bush) {
      // A rounded bush mass over the tile and the one above (16x32 sprite, L1663).
      ctx.fillStyle = COLORS.trunk;
      ctx.fillRect(-1, -6, 2, 6);
      ctx.fillStyle = leaf;
      ctx.fillRect(-6, -14, 12, 9);
      ctx.fillStyle = COLORS.canopy[1];
      ctx.fillRect(-4, -16, 8, 4);
    } else {
      // Seed -> sprout -> sapling: a stem that grows a pair of leaves (16x16 sprite, L1660-1662).
      const h = 3 + tree.growthStage * 3;
      ctx.fillStyle = leaf;
      ctx.fillRect(-1, -h, 2, h);
      if (tree.growthStage >= 1) {
        ctx.fillRect(-3, -h + 1, 2, 2);
        ctx.fillRect(1, -h + 1, 2, 2);
      }
    }
    ctx.restore();
    ctx.restore();
    paintLeaves(); // L1708: the leaf loop runs at every stage, bushes included
    return;
  }

  // Stage 5+: the canopy and (once felled) the stump.
  const canopyBaseY = y + ART_TILE; // the canopy's origin is the tile's bottom edge (L1692)
  if (!tree.stump || tree.falling) {
    // L1673/L1677: `Color.White * (PI/2 - |shakeRotation|)` — XNA saturates the colour channels at
    // 255, so any factor above 1 is a full-alpha shadow; the faithful mapping is a plain 0..1 clamp
    // with no rescale. Upright and shaken trees sit at factor ~PI/2 (full shadow); only the fall,
    // winding past a right angle, drives the factor to 0 and fades the shadow out.
    const shadowAlpha = clamp01(Math.PI / 2 - Math.abs(tree.shakeRotation));
    ctx.fillStyle = `rgba(0,0,0,${(0.22 * shadowAlpha).toFixed(3)})`;
    ctx.fillRect(x - 3, canopyBaseY - 1, ART_TILE + 6, 3);

    // L1679-1692: the canopy, rotated about its base, mirrored when `flipped`, faded by `alpha`.
    ctx.save();
    ctx.globalAlpha = clamp01(tree.alpha); // L1692: `Color.White * alpha`
    ctx.translate(x + ART_TILE / 2, canopyBaseY);
    if (tree.shakeRotation) ctx.rotate(tree.shakeRotation); // L1692
    if (tree.flipped) ctx.scale(-1, 1); // L1692: FlipHorizontally
    const variant = tree.treeType === PINE_TREE ? 2 : tree.treeType === LEAFY_TREE ? 1 : 0;
    if (tree.treeType === PINE_TREE) {
      // A pine: three stacked triangles narrowing to the top (the source's pine canopy frame).
      ctx.fillStyle = COLORS.trunk;
      ctx.fillRect(-1, -4, 2, 4);
      ctx.fillStyle = COLORS.canopy[variant];
      ctx.fillRect(-7, -10, 14, 7);
      ctx.fillRect(-5, -16, 10, 6);
      ctx.fillStyle = COLORS.canopy[(variant + 1) % 3];
      ctx.fillRect(-3, -21, 6, 5);
    } else {
      // Oak / maple: a broad rounded mass over a short trunk.
      ctx.fillStyle = COLORS.trunk;
      ctx.fillRect(-2, -8, 4, 8);
      ctx.fillStyle = COLORS.canopy[variant];
      ctx.fillRect(-9, -22, 18, 15);
      ctx.fillStyle = COLORS.canopy[(variant + 1) % 3];
      ctx.fillRect(-6, -26, 12, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(-9, -22, 18, 2);
    }
    // L1688-1691: moss shifts the sprite column — stood in here as mossy patches on the canopy.
    if (tree.hasMoss) {
      ctx.fillStyle = '#5a7d3a';
      ctx.fillRect(-5, -18, 4, 3);
      ctx.fillRect(2, -13, 3, 3);
    }
    ctx.restore();
  }

  if (tree.stump) {
    // L1694-1702: the stump, drawn when `health >= 1 || (!falling && health > -99)`.
    if (tree.health >= 1 || (!tree.falling && tree.health > -99)) {
      ctx.fillStyle = COLORS.trunk;
      ctx.fillRect(x + 5, canopyBaseY - 5, 6, 5);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x + 5, canopyBaseY - 5, 6, 1);
    }
    // L1703-1706: the chop marks, deepening as `health` falls below 4 — the source steps them by
    // `min(2, 3 - health)`; stood in here as a widening notch on the stump's face.
    if (tree.health < 4 && tree.health > -99) {
      const depth = Math.min(2, 3 - tree.health); // L1705: `Math.Min(2, (int)(3f - health))`
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(x + 6, canopyBaseY - 4 + depth, 4, 1);
    }
  }

  ctx.restore();

  paintLeaves();
}

/**
 * Procedural grass art, translated from the source's tuft loop ({@link Grass} —
 * StardewValley.TerrainFeatures/Grass.cs L528-536). The source draws `numberOfWeeds` tufts, each a
 * 15x20 sprite region picked by `whichWeed[i]` at row `grassSourceOffset`, positioned by the
 * `offset1..4` jitter arrays and rotated by `shakeRotation / (shakeRandom[i] + 1)` (L533-534). This
 * painter stands in for those frames with blade primitives; every input is ported state, no pixels
 * live in the sim.
 *
 * The wrapper anchors at the tile's top-left in sim px and scales up by `PIXEL_ZOOM`, so the art is in
 * 16-px-tile units. Tuft positions follow the source's layout (L533): tufts sit in a 2x2 grid across
 * the tile, each jittered by its offset pair, and each leans by the per-tuft shake angle.
 * @param {CanvasRenderingContext2D} ctx @param {import('../../../js/terrain/Grass.js').Grass} grass
 */
function paintGrass(ctx, grass) {
  const tile = grass.tile;
  if (!tile) return;
  ctx.save();
  ctx.translate(tile.x * SIM_TILE, tile.y * SIM_TILE);
  ctx.scale(PIXEL_ZOOM, PIXEL_ZOOM);
  const x = 0;
  const y = 0;

  // L533: the source's per-tuft layout. Tuft `i` (for `i != 4`) sits at
  // `(i % 2 * 32 + offset3[i] * 4 - 4 + 30, floor(i / 2) * 32 + offset4[i] * 4 + 40)` in sim px
  // from the tile's top-left; tuft 4 uses the alternate `offset1/offset2` pair. In art px (divide by
  // `PIXEL_ZOOM`) that is a 2x2 grid nudged by the jitter arrays.
  for (let i = 0; i < grass.numberOfWeeds; i++) {
    // L533: sim-px tuft anchor, then converted to art px by the wrapper's scale.
    const simX = i !== 4
      ? (i % 2) * 32 + grass._offset3[i] * 4 - 4 + 30
      : 16 + grass._offset1[i] * 4 - 4 + 30;
    const simY = i !== 4
      ? Math.floor(i / 2) * 32 + grass._offset4[i] * 4 + 40
      : 16 + grass._offset2[i] * 4 + 40;
    const ax = simX / PIXEL_ZOOM;
    const ay = simY / PIXEL_ZOOM;

    // L534: each tuft leans by `shakeRotation / (shakeRandom[i] + 1)` about its base, and flips
    // horizontally when `flip[i]` is set.
    const lean = grass.shakeRotation / ((grass._shakeRandom[i] ?? 0) + 1);
    ctx.save();
    ctx.translate(x + ax, y + ay);
    if (lean) ctx.rotate(lean);
    if (grass._flip[i]) ctx.scale(-1, 1); // L534: FlipHorizontally

    // L534: `whichWeed[i]` picks the blade colour (the source's 15-px-wide sprite column); the demo
    // maps it onto the three grass tones. A few blades per tuft stand in for the sprite.
    const tone = COLORS.grass[(grass._whichWeed[i] ?? 0) % COLORS.grass.length];
    ctx.fillStyle = tone;
    ctx.fillRect(-2, -5, 1, 5);
    ctx.fillRect(0, -7, 1, 7);
    ctx.fillRect(2, -4, 1, 4);
    ctx.fillStyle = COLORS.grassFleck;
    ctx.fillRect(1, -6, 1, 2);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * One line about a tile for the HUD's debug readout. A worked tile answers from its terrain feature,
 * because that is what the tile holds now: `HoeDirt` and, if it was sown, the `Crop` standing in it. The
 * wording comes from the same queries the tools use — `readyForHarvest` (HoeDirt.cs L451) and
 * `needsWatering` (L366) — so the readout cannot disagree with what clicking does.
 */
function tileName(world, tx, ty) {
  const feature = world.getTerrainFeatureAt(tx, ty);
  // Discriminate by the nominal tag (porting Rule 4 — the same check `_queueFeatures` uses to sort
  // features): a tile's terrain feature is a `HoeDirt`, a `Tree`, or a `Grass`, and only the first
  // answers the soil queries below. The old `if (dirt)` guard called `isWatered()` on ANY feature,
  // so resting the cursor on a tree or grass tile threw `isWatered is not a function` every frame
  // in the HUD hover readout. The dirt branch now checks `isHoeDirt` first.
  if (feature && feature.isHoeDirt === true) {
    const soil = feature.isWatered() ? 'tilled, wet' : 'tilled';
    const crop = feature.crop;
    if (!crop) return soil;
    const name = Crop.tryGetData(crop.seedIndex)?.name ?? 'crop';
    if (feature.readyForHarvest()) return `${name}, READY`;
    const thirsty = feature.needsWatering() && !feature.isWatered() ? ', needs water' : '';
    return `${name} phase ${crop.currentPhase + 1}/${Math.max(1, crop.phaseDays.length)}${thirsty}`;
  }
  if (feature && feature.isTree === true) return 'tree';
  // A `Grass` feature (and any untagged feature) falls through to the object/tile read below — a
  // grass tile's default is already 'grass'.
  const object = world.objectAtTile(tx, ty);
  if (object) {
    if (object.kind) return object.kind;
    // The chest is the one object without a `kind`: it is an `Object` whose surface is lid frames, not
    // a demo prop. Read the lid to say whether it stands closed or open.
    if (typeof object.currentLidFrame === 'number') {
      return object.currentLidFrame > object.startingLidFrame ? 'chest, open' : 'chest';
    }
    return 'object';
  }
  switch (world.tileAt(tx, ty)) {
    case TILE_TYPE.PATH:
      return 'path';
    case TILE_TYPE.WATER:
      return 'pond';
    case TILE_TYPE.SAND:
      return 'shore';
    case TILE_TYPE.MINE_ENTRANCE:
      return 'mine entrance';
    default:
      return 'grass';
  }
}

export {
  paintPlayerArt, paintMonsterArt, paintNpcArt, paintProp, paintResourceClump, paintStoneObject,
  paintChest, paintShippingBin, paintTree, paintGrass, tileName,
};
