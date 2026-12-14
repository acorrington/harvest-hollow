#!/usr/bin/env node
/**
 * Harvest Hollow — Zero-Dependency Port Audit Script
 *
 * The three-layer import graph (Phase 5): `src/engine/` is the game-agnostic runtime (imports
 * only `src/engine/`, carries no game branding), `src/js/` is the ported sim (imports only
 * `src/js/`, headless — Rules 1-7 govern it), and `src/games/<game>/` is the shell (ruleset,
 * render, HUD, world glue; may import the other two). Host detection below covers both host
 * layers plus any `main.js` entry: those files carry no C# counterpart, so Rule 1 and the
 * sim-only Rule 5 import check skip them.
 *
 * Checks:
 *   1. Missing C# line citations on classes & ported methods (Rule 1)
 *   2. Cross-port `instanceof` usage (Rule 4)
 *   3. Illegal GameLocation/Farmer imports & circular ES imports (Rules 5 & 7)
 *   4. `Q-###` quirk IDs synced against quirks.md (Rule 3)
 *   5. Optional (--verify-source): verify every cited File.cs Lstart[-Lend]
 *      against actual files and line counts in Source Code/ (Rule 1)
 *   6. Source drift: snapshot the SHA-256 of every .cs file in Source Code/ into a
 *      local manifest and, when the tree changes since the last snapshot, write a
 *      review list of the JS citations that point at the changed files. Run with
 *      --update-source-manifest to re-baseline after reviewing.
 *   7. Engine Boundary: `src/engine/` imports only from inside itself, no game branding.
 *   8. Sim Boundary + Rule 6: `src/js/` imports only from inside itself, and no Canvas/DOM
 *      identifier survives in its code.
 *
 * Usage:
 *   node scripts/audit-port.mjs [targetDir] [--quirks quirks.md] [--verify-source] [--source-dir "Source Code"] [--strict] [--update-source-manifest]
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import crypto from 'node:crypto';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'Source Code',
  'scripts',
  'dist',
  'build',
  'assets',
]);

const IGNORED_CS_DIRS = new Set(['.git', 'bin', 'obj', 'node_modules']);

const BUILTIN_INSTANCEOF = new Set([
  'Array', 'ArrayBuffer', 'Date', 'Error', 'EvalError', 'Map', 'Promise',
  'RangeError', 'ReferenceError', 'RegExp', 'Set', 'SyntaxError', 'TypeError',
  'URIError', 'WeakMap', 'WeakSet', 'Int8Array', 'Uint8Array', 'Int16Array',
  'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array',
  'HTMLElement', 'HTMLCanvasElement', 'CanvasRenderingContext2D',
]);

const SKIP_METHOD_NAMES = new Set([
  'constructor', 'draw', 'initRender', 'if', 'for', 'while', 'switch',
  'catch', 'with', 'return', 'function',
]);

const CITATION_RE = /\b(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_]+\.cs\s+L\d+(?:-L?\d+)?\b/;
const CITATION_GLOBAL_RE = /(?<![A-Za-z0-9_./-])((?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_]+\.cs)\s+L(\d+)(?:-L?(\d+))?\b/g;
const PLACEHOLDER_CITATION_RE = /(?<![A-Za-z0-9_./-])((?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_]+\.cs)\s+L\?+(?:-L?\?+)?\b/g;

// The codebase's other accepted citation style: a bare `(L123-456)` / `(L123)` line reference, valid
// when the file's header establishes which C# file it ports (see `headerEstablishesSource`). These
// are counted for Rule 1 but not verifiable by Check 5 (the file is implicit), so prefer
// `File.cs L...` wherever the citation stands alone.
const BARE_CITATION_RE = /\bL\d+(?:-L?\d+)?\b/;

// Host-side files have no C# counterpart to cite (the engine loop, input polling, the game shell):
// Rule 1 is skipped for them, and `// audit-ignore-file` remains available for anything else.
// Phase 5's three-layer graph: `src/engine/` (game-agnostic runtime), `src/js/` (the ported sim —
// the ONLY layer Rules 1-7 govern), and `src/games/` (per-game shell: ruleset, render, HUD, world).
// A file is host-side when it is a `main.js` entry or lives under `src/engine/` or `src/games/`
// (resolved by directory prefix in the main loop, since both roots depend on the CLI target).
const HOST_FILE_RE = /(?:^|[\\/])main\.js$/i;

// Rule 6's pixel surface: identifiers that only make sense next to a canvas or a DOM. Matched
// against code with comments and strings stripped, so header prose about `SpriteBatch` stays legal.
const SIM_DOM_RE = /\b(document|window|canvas|ctx|getContext|SpriteBatch|CanvasRenderingContext2D|HTMLCanvasElement|HTMLImageElement|ImageBitmap|requestAnimationFrame|cancelAnimationFrame|addEventListener|removeEventListener|localStorage|sessionStorage|alert|confirm|fetch|XMLHttpRequest|AudioContext|OffscreenCanvas)\b/;

const IGNORE_FILE_RE = /\/\/\s*audit-ignore-file\b/;
const IGNORE_CITATION_RE = /\/\/\s*audit-ignore-citation\b/;
const IGNORE_INSTANCEOF_RE = /\/\/\s*audit-ignore-instanceof\b/;
const QUIRK_ID_RE = /\bQ-(\d{3,})\b/g;

// --- CLI args ---
const args = process.argv.slice(2);
let targetDir = '.';
let quirksFile = 'quirks.md';
let sourceDirArg = 'Source Code';
let verifySource = false;
let strict = false;
let updateManifest = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--quirks' && args[i + 1]) {
    quirksFile = args[++i];
  } else if (args[i] === '--verify-source') {
    verifySource = true;
  } else if (args[i] === '--source-dir' && args[i + 1]) {
    sourceDirArg = args[++i];
    verifySource = true;
  } else if (args[i] === '--strict') {
    strict = true;
  } else if (args[i] === '--update-source-manifest') {
    updateManifest = true;
  } else if (!args[i].startsWith('-')) {
    targetDir = args[i];
  }
}

const rootDir = path.resolve(targetDir);
const quirksPath = path.resolve(quirksFile);
const sourceDir = path.resolve(sourceDirArg);

const errors = [];
const warnings = [];

const rel = (p) => path.relative(process.cwd(), p).replaceAll('\\', '/');
const relRoot = (p) => path.relative(rootDir, p).replaceAll('\\', '/');
const addError = (file, line, rule, msg) => errors.push({ file, line, rule, msg });
const addWarn = (file, line, rule, msg) => warnings.push({ file, line, rule, msg });

// Source-drift artifacts live under the project's meta dir and are gitignored: the manifest is a
// local snapshot of the (gitignored) decompiled tree, and the review list is generated from it.
const manifestPath = path.resolve(rootDir, '.opencode', 'source-manifest.json');
const reviewPath = path.resolve(rootDir, '.opencode', 'source-review.md');

// --- File walkers (skip symlinks explicitly) ---
function walkFiles(dir, extRe, ignoredDirs, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirs.has(entry.name)) walkFiles(full, extRe, ignoredDirs, out);
    } else if (entry.isFile() && extRe.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function lineCountOf(text) {
  if (text.length === 0) return 0;
  return text.replace(/\r?\n$/, '').split(/\r?\n/).length;
}

function countFileLines(filePath) {
  return lineCountOf(fs.readFileSync(filePath, 'utf8'));
}

// --- Source Code/ index (lazy line counting) ---
function buildSourceIndex(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    addError(dir, 1, 'Verify', `--verify-source enabled, but source directory '${rel(dir)}' does not exist.`);
    return null;
  }

  const csFiles = walkFiles(dir, /\.cs$/i, IGNORED_CS_DIRS);
  const all = [];
  const byBase = new Map();
  const byBaseLower = new Map();

  for (const fullPath of csFiles) {
    const relPath = path.relative(dir, fullPath).replaceAll('\\', '/');
    const base = path.basename(fullPath);
    const entry = { fullPath, relPath, base, lineCount: null };
    all.push(entry);

    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push(entry);

    const lower = base.toLowerCase();
    if (!byBaseLower.has(lower)) byBaseLower.set(lower, []);
    byBaseLower.get(lower).push(entry);
  }

  return { dir, all, byBase, byBaseLower };
}

function getLineCount(entry) {
  if (entry.lineCount === null) {
    entry.lineCount = countFileLines(entry.fullPath);
  }
  return entry.lineCount;
}

function resolveSourceEntries(citedFile, index) {
  const normalized = citedFile.replaceAll('\\', '/');

  if (normalized.includes('/')) {
    const suffix = `/${normalized}`;
    const exact = index.all.filter((e) => e.relPath === normalized || e.relPath.endsWith(suffix));
    if (exact.length > 0) return { entries: exact, caseMismatch: false };

    const lower = normalized.toLowerCase();
    const lowerSuffix = `/${lower}`;
    const ci = index.all.filter((e) => {
      const r = e.relPath.toLowerCase();
      return r === lower || r.endsWith(lowerSuffix);
    });
    return { entries: ci, caseMismatch: ci.length > 0 };
  }

  const exact = index.byBase.get(normalized);
  if (exact && exact.length > 0) return { entries: exact, caseMismatch: false };

  const ci = index.byBaseLower.get(normalized.toLowerCase()) ?? [];
  return { entries: ci, caseMismatch: ci.length > 0 };
}

// --- Check 6: Source drift tracking ---
// The decompiled tree in `Source Code/` is the ground truth every citation points at. When that tree
// is refreshed (a new decompile drop), line numbers shift and existing citations can go stale. We
// snapshot the SHA-256 + line count of every `.cs` file into a local manifest; on the next run we diff
// the snapshot against the manifest and, for every changed file, list the JS citations that resolve to
// it so a human (or agent) can re-verify them. The manifest and the generated review list are local
// artifacts (gitignored) — the decompile itself is never tracked.

/**
 * Walk the source tree, hash every `.cs` file, and build both the snapshot (relPath -> {hash, lines})
 * and a citation-resolution index shaped like {@link buildSourceIndex}'s (entries carry `relPath`, which
 * is all {@link resolveSourceEntries} needs).
 * @param {string} dir resolved source directory
 * @returns {{ snapshot: Map<string, {hash: string, lines: number}>, index: object }}
 */
function buildSourceSnapshot(dir) {
  const csFiles = walkFiles(dir, /\.cs$/i, IGNORED_CS_DIRS);
  const snapshot = new Map();
  const all = [];
  const byBase = new Map();
  const byBaseLower = new Map();

  for (const fullPath of csFiles) {
    const relPath = path.relative(dir, fullPath).replaceAll('\\', '/');
    const base = path.basename(fullPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    snapshot.set(relPath, { hash, lines: lineCountOf(content) });

    const entry = { fullPath, relPath, base };
    all.push(entry);
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push(entry);
    const lower = base.toLowerCase();
    if (!byBaseLower.has(lower)) byBaseLower.set(lower, []);
    byBaseLower.get(lower).push(entry);
  }

  return { snapshot, index: { dir, all, byBase, byBaseLower } };
}

/**
 * Diff a previously stored manifest file map against a fresh snapshot.
 * @param {Map<string, {hash: string, lines: number}>} oldFiles
 * @param {Map<string, {hash: string, lines: number}>} current
 */
function diffSnapshots(oldFiles, current) {
  const added = [];
  const modified = [];
  const deleted = [];

  for (const [relPath, cur] of current) {
    const old = oldFiles.get(relPath);
    if (!old) added.push({ relPath, cur });
    else if (old.hash !== cur.hash) modified.push({ relPath, old, cur });
  }
  for (const [relPath, old] of oldFiles) {
    if (!current.has(relPath)) deleted.push({ relPath, old });
  }

  added.sort((a, b) => a.relPath.localeCompare(b.relPath));
  modified.sort((a, b) => a.relPath.localeCompare(b.relPath));
  deleted.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return { added, modified, deleted };
}

/**
 * Load the stored manifest. Returns `null` when absent or unreadable (the caller then re-baselines).
 * @param {string} p manifest path
 * @returns {{ sourceDir: string, generatedAt: string, files: Map<string, {hash: string, lines: number}> } | null}
 */
function loadManifest(p) {
  if (!fs.existsSync(p)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!data || typeof data !== 'object' || !data.files || typeof data.files !== 'object') return null;
    const files = new Map();
    for (const [k, v] of Object.entries(data.files)) {
      if (v && typeof v.hash === 'string') files.set(k, { hash: v.hash, lines: v.lines ?? 0 });
    }
    return { sourceDir: data.sourceDir ?? '', generatedAt: data.generatedAt ?? '', files };
  } catch {
    return null;
  }
}

/**
 * Write the manifest snapshot.
 * @param {string} p manifest path
 * @param {string} sourceDir resolved source directory
 * @param {Map<string, {hash: string, lines: number}>} snapshot
 */
function saveManifest(p, sourceDir, snapshot) {
  const files = {};
  for (const [relPath, { hash, lines }] of snapshot) files[relPath] = { hash, lines };
  const data = {
    version: 1,
    sourceDir: rel(path.resolve(sourceDir)),
    generatedAt: new Date().toISOString(),
    files,
  };
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * For one JS file, collect every citation whose resolved target is a changed source file.
 * @param {string} file absolute JS file path
 * @param {string[]} rawLines
 * @param {object} index citation-resolution index from {@link buildSourceSnapshot}
 * @param {Set<string>} changedRelPaths relPaths of modified/deleted source files
 * @param {Map<string, Array<{jsFile: string, lineNo: number, text: string}>>} affected accumulator
 */
function collectDriftCitations(file, rawLines, index, changedRelPaths, affected) {
  for (let i = 0; i < rawLines.length; i++) {
    for (const m of rawLines[i].matchAll(CITATION_GLOBAL_RE)) {
      const { entries } = resolveSourceEntries(m[1], index);
      for (const e of entries) {
        if (!changedRelPaths.has(e.relPath)) continue;
        if (!affected.has(e.relPath)) affected.set(e.relPath, []);
        affected.get(e.relPath).push({ jsFile: file, lineNo: i + 1, text: m[0] });
      }
    }
  }
}

/**
 * Render the drift review list (markdown) and write it to {@link reviewPath}.
 * @param {object} tracking drift tracking state
 * @param {Map<string, Array<{jsFile: string, lineNo: number, text: string}>>} affected
 */
function writeReviewList(tracking, affected) {
  const { diff } = tracking;
  const out = [];
  let affectedTotal = 0;
  for (const cites of affected.values()) affectedTotal += cites.length;

  out.push('# Source Code drift review');
  out.push('');
  out.push(`Generated: ${new Date().toISOString()}`);
  out.push(`Source dir: ${relRoot(tracking.sourceDir)}`);
  out.push(`Manifest: ${relRoot(manifestPath)}`);
  out.push('');
  out.push('Citations below may be stale because the C# file they point at changed. Re-verify each');
  out.push('against the refreshed `Source Code/` tree, fix the line range, then re-baseline with');
  out.push('`node scripts/audit-port.mjs --update-source-manifest`.');
  out.push('');
  out.push('## Summary');
  out.push(`- Modified: ${diff.modified.length} file(s)`);
  out.push(`- Added: ${diff.added.length} file(s)`);
  out.push(`- Deleted: ${diff.deleted.length} file(s)`);
  out.push(`- Affected JS citations: ${affectedTotal} across ${affected.size} changed file(s)`);
  out.push('');

  const citeBlock = (relPath) => {
    const cites = affected.get(relPath) ?? [];
    if (cites.length === 0) return ['- No JS citation references this file.'];
    return cites.map((c) => `- ${relRoot(c.jsFile)}:${c.lineNo} — \`${c.text}\``);
  };

  out.push('## Modified files');
  if (diff.modified.length === 0) out.push('- none');
  for (const m of diff.modified) {
    const delta = m.cur.lines - m.old.lines;
    const sign = delta >= 0 ? '+' : '';
    out.push('');
    out.push(`### ${m.relPath}  (${m.old.lines} → ${m.cur.lines} lines, ${sign}${delta})`);
    out.push(...citeBlock(m.relPath));
  }
  out.push('');

  out.push('## Deleted files');
  if (diff.deleted.length === 0) out.push('- none');
  for (const d of diff.deleted) {
    out.push('');
    out.push(`### ${d.relPath}  (${d.old.lines} lines)`);
    out.push(...citeBlock(d.relPath));
  }
  out.push('');

  out.push('## Added files');
  if (diff.added.length === 0) out.push('- none');
  for (const a of diff.added) out.push(`- ${a.relPath}  (${a.cur.lines} lines)`);
  out.push('');

  fs.mkdirSync(path.dirname(reviewPath), { recursive: true });
  fs.writeFileSync(reviewPath, `${out.join('\n')}`);
  return affectedTotal;
}

// --- Lexer helpers (preserve line count so line numbers never drift) ---
function stripComments(src, blankStrings = false) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < src.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    if (ch === '\'' || ch === '"') {
      const quote = ch;
      out += blankStrings ? ' ' : ch;
      i++;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) {
          out += blankStrings ? (src[i + 1] === '\n' ? ' \n' : '  ') : src.slice(i, i + 2);
          i += 2;
          continue;
        }
        out += blankStrings ? (src[i] === '\n' ? '\n' : ' ') : src[i];
        i++;
      }
      if (i < src.length) {
        out += blankStrings ? ' ' : src[i];
        i++;
      }
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

// Whether the file's opening comment block establishes which C# file it ports — the precondition
// that makes a bare `(L...)` citation meaningful.
function headerEstablishesSource(rawLines, limit = 80) {
  const head = rawLines.slice(0, limit).join('\n');
  return /(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_]+\.cs\b/.test(head);
}

function hasCitationAbove(rawLines, lineIdx, allowBare = false) {
  const counts = (text) =>
    CITATION_RE.test(text) || IGNORE_CITATION_RE.test(text) || (allowBare && BARE_CITATION_RE.test(text));

  if (counts(rawLines[lineIdx])) {
    return true;
  }

  let inBlockComment = false;
  for (let i = lineIdx - 1; i >= Math.max(0, lineIdx - 30); i--) {
    const trimmed = rawLines[i].trim();
    if (trimmed === '') continue;

    if (inBlockComment) {
      if (counts(trimmed)) return true;
      if (trimmed.includes('/*')) inBlockComment = false;
      continue;
    }

    if (trimmed.endsWith('*/')) {
      if (counts(trimmed)) return true;
      if (!trimmed.includes('/*')) inBlockComment = true;
      continue;
    }

    if (trimmed.startsWith('//')) {
      if (counts(trimmed)) return true;
      continue;
    }

    break;
  }
  return false;
}

// --- Load quirks.md catalog ---
// Definitions are recognized in all three formats the catalog uses:
//   - `### Q-###: …`            full Entry Template entries (the format new quirks are logged in)
//   - `| `Q-###` | …`           Index / phase-table rows (the 111 legacy catalogued quirks)
//   - `- **Q-### — …**`         Host-section bullets
// Only full entries generate the "catalogued but never referenced" warning: legacy rows pin their
// tests by description in the catalog's own "Pinned by" column, not by embedding the ID in JS.
function loadQuirksCatalog(filePath) {
  if (!fs.existsSync(filePath)) {
    addWarn(filePath, 1, 'Rule 3', 'quirks.md not found; skipping quirk cross-check.');
    return null;
  }
  const defined = new Map();
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    const record = (id, fullEntry, rest = '') => {
      if (!defined.has(id)) {
        defined.set(id, { line: idx + 1, isExample: /\(Example\)/i.test(rest), fullEntry });
      }
    };

    const header = line.match(/^###\s+(Q-\d{3,})\b(.*)$/);
    if (header) {
      record(header[1], true, header[2]);
      return;
    }
    const row = line.match(/^\|\s*`(Q-\d{3,})`\s*\|/);
    if (row) {
      record(row[1], false);
      return;
    }
    const bullet = line.match(/^-\s+\*\*(Q-\d{3,})\b/);
    if (bullet) {
      record(bullet[1], false);
    }
  });
  return defined;
}

// --- Check 1: Missing C# citations ---
function checkCitations(file, rawLines, cleanLines, allowBare = false) {
  let braceDepth = 0;
  let parenDepth = 0;
  const classDepths = [];

  for (let i = 0; i < cleanLines.length; i++) {
    const line = cleanLines[i];
    const lineNo = i + 1;

    const classMatch = line.match(/^\s*(?:export\s+(?:default\s+)?)?class\s+([A-Za-z_$][\w$]*)\b/);
    if (classMatch && parenDepth === 0) {
      if (!hasCitationAbove(rawLines, i, allowBare)) {
        addError(file, lineNo, 'Rule 1', `Class '${classMatch[1]}' is missing a C# citation (e.g. File.cs L10-20).`);
      }
      classDepths.push(braceDepth + 1);
    }

    const activeClassDepth = classDepths[classDepths.length - 1];
    if (activeClassDepth !== undefined && braceDepth === activeClassDepth && parenDepth === 0) {
      const methodMatch = line.match(
        /^\s*(?:static\s+|async\s+|get\s+|set\s+)*([a-z][A-Za-z0-9_]*)\s*\(/
      );
      if (methodMatch) {
        const name = methodMatch[1];
        const beforeParen = line.slice(0, line.indexOf('('));
        const isFieldAssignment = beforeParen.includes('=');
        if (!isFieldAssignment && !name.startsWith('_') && !SKIP_METHOD_NAMES.has(name)) {
          if (!hasCitationAbove(rawLines, i, allowBare)) {
            addError(file, lineNo, 'Rule 1', `Method '${name}()' is missing a C# line citation.`);
          }
        }
      }
    }

    for (const ch of line) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
        while (classDepths.length && braceDepth < classDepths[classDepths.length - 1]) {
          classDepths.pop();
        }
      } else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    }
  }
}

// --- Check 2: Cross-port instanceof ---
function checkInstanceof(file, rawLines, cleanLines) {
  const re = /\binstanceof\s+([A-Za-z_$][\w$]*)/g;
  for (let i = 0; i < cleanLines.length; i++) {
    if (IGNORE_INSTANCEOF_RE.test(rawLines[i])) continue;
    for (const m of cleanLines[i].matchAll(re)) {
      const target = m[1];
      if (!BUILTIN_INSTANCEOF.has(target)) {
        addError(
          file,
          i + 1,
          'Rule 4',
          `Cross-port 'instanceof ${target}' is forbidden; use a nominal type tag instead.`
        );
      }
    }
  }
}

// --- Check 3: Import rules (Rules 5 & 7) & graph edges ---
// Rule 5 (duck-type 'location'/'who', never import the base without extending it) governs the
// ported sim in `src/js/` only. Host files (`src/engine/`, `src/games/`, any `main.js`) are
// glue: they legitimately import ported classes to instantiate or duck-type them, so their
// imports are collected for cycle detection (Rule 7 / ES Cycle) but not Rule-5-checked.
function extractImportsAndCheckRules(file, codeWithStrings, codeNoStrings, isHostFile = false) {
  const imports = [];
  const extendsGameLocation = /\bextends\s+GameLocation\b/.test(codeNoStrings);
  const extendsFarmer = /\bextends\s+Farmer\b/.test(codeNoStrings);
  const isBaseGameLocation = path.basename(file) === 'GameLocation.js';

  const importRe = /\bimport\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of codeWithStrings.matchAll(importRe)) {
    const spec = m[1] || m[2];
    if (!spec.startsWith('.')) continue;

    const lineNo = codeWithStrings.slice(0, m.index).split('\n').length;
    let resolved = path.resolve(path.dirname(file), spec);
    if (!fs.existsSync(resolved) && fs.existsSync(`${resolved}.js`)) {
      resolved = `${resolved}.js`;
    }
    imports.push({ resolved, lineNo, spec });

    if (isHostFile) continue;
    const importedBase = path.basename(resolved);
    if (importedBase === 'GameLocation.js' && !extendsGameLocation && !isBaseGameLocation) {
      addError(
        file,
        lineNo,
        'Rule 5',
        `Imports '${spec}' without extending GameLocation; duck-type 'location' instead.`
      );
    }
    if (importedBase === 'Farmer.js' && !extendsFarmer) {
      addError(
        file,
        lineNo,
        'Rule 5',
        `Imports '${spec}' without extending Farmer; duck-type 'who' instead.`
      );
    }
  }
  return imports;
}

// --- Check 3b: Circular ES module detection ---
function detectImportCycles(graph) {
  const state = new Map();
  const stack = [];
  const reported = new Set();

  function dfs(node) {
    state.set(node, 1);
    stack.push(node);

    for (const edge of graph.get(node) ?? []) {
      const next = edge.resolved;
      if (!graph.has(next)) continue;

      if (state.get(next) === 1) {
        const startIdx = stack.indexOf(next);
        const cycleNodes = [...stack.slice(startIdx), next].map(rel);
        const key = cycleNodes.slice(0, -1).sort().join('|');
        if (!reported.has(key)) {
          reported.add(key);
          const involvesGL = cycleNodes.some((p) => p.endsWith('GameLocation.js'));
          addError(
            node,
            edge.lineNo,
            involvesGL ? 'Rule 5/7' : 'ES Cycle',
            `Circular ES module import: ${cycleNodes.join(' -> ')}`
          );
        }
      } else if (!state.get(next)) {
        dfs(next);
      }
    }

    stack.pop();
    state.set(node, 2);
  }

  for (const node of graph.keys()) {
    if (!state.get(node)) dfs(node);
  }
}

// --- Check 5: Verify C# citations against Source Code/ ---
function verifySourceCitations(file, rawLines, sourceIndex) {
  let checked = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const lineNo = i + 1;

    for (const pm of line.matchAll(PLACEHOLDER_CITATION_RE)) {
      addError(file, lineNo, 'Verify', `Unresolved placeholder citation '${pm[0]}'.`);
    }

    for (const m of line.matchAll(CITATION_GLOBAL_RE)) {
      checked++;
      const citedFile = m[1];
      const start = Number(m[2]);
      const end = m[3] !== undefined ? Number(m[3]) : null;
      const rangeText = end !== null ? `L${start}-${end}` : `L${start}`;

      if (start < 1) {
        addError(file, lineNo, 'Verify', `Invalid citation '${citedFile} ${rangeText}': line numbers start at 1.`);
        continue;
      }
      if (end !== null && end < start) {
        addError(file, lineNo, 'Verify', `Inverted citation range '${citedFile} ${rangeText}'.`);
        continue;
      }

      const { entries, caseMismatch } = resolveSourceEntries(citedFile, sourceIndex);
      if (entries.length === 0) {
        addError(
          file,
          lineNo,
          'Verify',
          `Cited file '${citedFile}' (${rangeText}) was not found in '${rel(sourceIndex.dir)}'.`
        );
        continue;
      }

      if (caseMismatch) {
        addWarn(
          file,
          lineNo,
          'Verify',
          `Citation '${citedFile}' differs in casing from '${entries[0].relPath}'.`
        );
      }

      const maxCited = end ?? start;

      if (entries.length === 1) {
        const lineCount = getLineCount(entries[0]);
        if (maxCited > lineCount) {
          addError(
            file,
            lineNo,
            'Verify',
            `Citation '${citedFile} ${rangeText}' exceeds ${entries[0].relPath} (${lineCount} lines).`
          );
        }
      } else {
        const matching = entries.filter((e) => maxCited <= getLineCount(e));
        const candidates = entries.map((e) => `${e.relPath} (${getLineCount(e)}L)`).join(', ');
        if (matching.length === 0) {
          addError(
            file,
            lineNo,
            'Verify',
            `Citation '${citedFile} ${rangeText}' exceeds all matching files: ${candidates}.`
          );
        } else {
          addWarn(
            file,
            lineNo,
            'Verify',
            `Ambiguous citation '${citedFile}' matches multiple files (${candidates}); qualify with a relative path.`
          );
        }
      }
    }
  }

  return checked;
}

// --- Run Audit ---
const allFiles = walkFiles(rootDir, /\.(?:m?js)$/, IGNORED_DIRS);
const quirksCatalog = loadQuirksCatalog(quirksPath);
const sourceIndex = verifySource ? buildSourceIndex(sourceDir) : null;
const referencedQuirks = new Set();
const importGraph = new Map();
let totalVerifiedCitations = 0;

// Check 6: source-drift snapshot. Runs whenever the source tree is present (independent of
// --verify-source, which only re-checks citation ranges). `tracking.status` is one of:
//   skipped  — no Source Code/ directory
//   baseline — no manifest yet; wrote one from the current tree
//   clean    — manifest matches the tree
//   drift    — tree changed since the manifest; a review list is written below
//   updated  — --update-source-manifest re-baselined the manifest
const tracking = {
  status: 'skipped',
  sourceDir,
  diff: null,
  changedRelPaths: new Set(),
  index: null,
  snapshotCount: 0,
};
const affectedCitations = new Map(); // changed relPath -> [{jsFile, lineNo, text}]

if (fs.existsSync(sourceDir) && fs.statSync(sourceDir).isDirectory()) {
  const { snapshot, index } = buildSourceSnapshot(sourceDir);
  tracking.index = index;
  tracking.snapshotCount = snapshot.size;
  const manifest = loadManifest(manifestPath);

  if (!manifest) {
    saveManifest(manifestPath, sourceDir, snapshot);
    tracking.status = 'baseline';
  } else if (updateManifest) {
    tracking.diff = diffSnapshots(manifest.files, snapshot);
    saveManifest(manifestPath, sourceDir, snapshot);
    tracking.status = 'updated';
  } else {
    const diff = diffSnapshots(manifest.files, snapshot);
    const hasChanges = diff.added.length > 0 || diff.modified.length > 0 || diff.deleted.length > 0;
    if (!hasChanges) {
      tracking.status = 'clean';
    } else {
      tracking.status = 'drift';
      tracking.diff = diff;
      for (const m of diff.modified) tracking.changedRelPaths.add(m.relPath);
      for (const d of diff.deleted) tracking.changedRelPaths.add(d.relPath);
    }
  }
}

for (const file of allFiles) {
  const raw = fs.readFileSync(file, 'utf8');
  const rawLines = raw.split(/\r?\n/);
  const isTestFile = /(?:^|[\\/])tests?[\\/]|(?:\.test|\.spec)\.m?js$/i.test(file);

  // Check 4: Track Q-### references across both source and test files
  if (quirksCatalog) {
    rawLines.forEach((line, idx) => {
      for (const m of line.matchAll(QUIRK_ID_RE)) {
        const id = `Q-${m[1]}`;
        referencedQuirks.add(id);
        if (!quirksCatalog.has(id)) {
          addError(file, idx + 1, 'Rule 3', `References '${id}', which is not defined in ${rel(quirksPath)}.`);
        }
      }
    });
  }

  // Check 5: Verify C# file & line ranges across both source and test files
  if (sourceIndex) {
    totalVerifiedCitations += verifySourceCitations(file, rawLines, sourceIndex);
  }

  // Check 6: collect citations that point at a drifted source file (all files, tests included).
  if (tracking.status === 'drift' && tracking.changedRelPaths.size > 0) {
    collectDriftCitations(file, rawLines, tracking.index, tracking.changedRelPaths, affectedCitations);
  }

  if (isTestFile || IGNORE_FILE_RE.test(raw)) continue;

  const codeWithStrings = stripComments(raw, false);
  const codeNoStrings = stripComments(raw, true);
  const cleanLines = codeNoStrings.split(/\r?\n/);

  const engineDir = path.resolve(rootDir, 'engine');
  const gamesDir = path.resolve(rootDir, 'games');
  const simDir = path.resolve(rootDir, 'js');
  const resolvedFile = path.resolve(file);

  // Check 10: the `src/engine/` runtime is game-agnostic — it may only import from inside
  // `src/engine/`, and it must carry no game branding anywhere (strings or comments included).
  // A violation means the engine has grown a dependency on the shell and can no longer be lifted
  // into another project untouched. The other two layers are host-side (host detection below)
  // and one-way by contract: `src/games/` may import the engine and the sim, the sim may import
  // nothing outside itself (Check 11), and the engine may import neither.
  if (resolvedFile.startsWith(engineDir + path.sep)) {
    const engineImportRe = /\bimport\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const m of codeWithStrings.matchAll(engineImportRe)) {
      const spec = m[1] || m[2];
      if (!spec.startsWith('.')) continue;
      const lineNo = codeWithStrings.slice(0, m.index).split('\n').length;
      let resolved = path.resolve(path.dirname(file), spec);
      if (!fs.existsSync(resolved) && fs.existsSync(`${resolved}.js`)) {
        resolved = `${resolved}.js`;
      }
      if (!resolved.startsWith(engineDir + path.sep)) {
        addError(file, lineNo, 'Engine Boundary', `Engine file imports outside src/engine/: '${spec}'.`);
      }
    }
    const brandingRe = /HARVEST\s+HOLLOW|FARM\s+DEMO/i; // every shipped game's name, past and future
    rawLines.forEach((line, idx) => {
      if (brandingRe.test(line)) {
        addError(file, idx + 1, 'Engine Boundary', 'Engine file carries game branding; keep src/engine/ game-agnostic.');
      }
    });
  }

  // Check 11: the ported sim (`src/js/`) is headless in both senses of the word. Layer half:
  // it may only import from inside `src/js/` — no upward dependency on the engine or on any game
  // shell (the engine may not see it either; Check 10). Pixel half (Rule 6): ports expose state,
  // never pixels — no Canvas/DOM identifier survives in the sim's code (comments and strings are
  // stripped first, so prose about `SpriteBatch` in a header stays legal).
  if (resolvedFile.startsWith(simDir + path.sep)) {
    const simImportRe = /\bimport\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const m of codeWithStrings.matchAll(simImportRe)) {
      const spec = m[1] || m[2];
      if (!spec.startsWith('.')) continue;
      const lineNo = codeWithStrings.slice(0, m.index).split('\n').length;
      let resolved = path.resolve(path.dirname(file), spec);
      if (!fs.existsSync(resolved) && fs.existsSync(`${resolved}.js`)) {
        resolved = `${resolved}.js`;
      }
      if (!resolved.startsWith(simDir + path.sep)) {
        addError(file, lineNo, 'Sim Boundary', `Ported sim imports outside src/js/: '${spec}'.`);
      }
    }
    cleanLines.forEach((line, idx) => {
      const m = line.match(SIM_DOM_RE);
      if (m) {
        addError(
          file,
          idx + 1,
          'Rule 6',
          `Ported sim references '${m[1]}' — ports expose state, never pixels; move the drawing to the game shell.`
        );
      }
    });
  }

  // Host-side files (the engine loop, input polling, the game shell) have no C# counterpart to cite,
  // so Rule 1 is skipped for them; their instanceof/import checks still run. Rules 5 & 7's import
  // half is likewise sim-only (see `extractImportsAndCheckRules`).
  const isHostFile =
    HOST_FILE_RE.test(file) ||
    resolvedFile.startsWith(engineDir + path.sep) ||
    resolvedFile.startsWith(gamesDir + path.sep);
  if (!isHostFile) {
    checkCitations(file, rawLines, cleanLines, headerEstablishesSource(rawLines));
  }
  checkInstanceof(file, rawLines, cleanLines);
  importGraph.set(file, extractImportsAndCheckRules(file, codeWithStrings, codeNoStrings, isHostFile));
}

detectImportCycles(importGraph);

if (quirksCatalog) {
  for (const [id, info] of quirksCatalog.entries()) {
    if (!info.fullEntry || info.isExample) continue; // see loadQuirksCatalog: legacy rows pin by description
    if (!referencedQuirks.has(id)) {
      addWarn(quirksPath, info.line, 'Rule 3', `Catalogued quirk '${id}' is not referenced in any JS file or test.`);
    }
  }
}

// Check 6 (post-pass): on drift, write the review list and surface it as warnings. The per-file
// warnings are capped so a whole-tree re-decompile does not flood the report; the review list
// always carries the full detail.
let affectedTotal = 0;
let trackingSummary = '';

if (tracking.status === 'skipped') {
  trackingSummary = ` Source drift: skipped (no '${rel(sourceDir)}' directory).`;
} else if (tracking.status === 'baseline') {
  trackingSummary = ` Source drift: baseline written to '${relRoot(manifestPath)}' (${tracking.snapshotCount} file(s)).`;
} else if (tracking.status === 'clean') {
  trackingSummary = ` Source drift: no changes since baseline (${tracking.snapshotCount} file(s)).`;
} else if (tracking.status === 'updated') {
  const d = tracking.diff;
  trackingSummary =
    ` Source drift: manifest re-baselined to '${relRoot(manifestPath)}' (${tracking.snapshotCount} file(s);` +
    ` was ${d.modified.length} modified, ${d.added.length} added, ${d.deleted.length} deleted).`;
} else if (tracking.status === 'drift') {
  const d = tracking.diff;
  affectedTotal = writeReviewList(tracking, affectedCitations);

  const changedWithCitations = [...affectedCitations.entries()].sort(
    (a, b) => b[1].length - a[1].length
  );
  const CAP = 15;
  for (const [relPath, cites] of changedWithCitations.slice(0, CAP)) {
    const jsFiles = new Set(cites.map((c) => c.jsFile));
    addWarn(
      path.join(sourceDir, relPath),
      1,
      'Source Drift',
      `changed source file; ${cites.length} citation(s) in ${jsFiles.size} JS file(s) may be stale. ` +
        `See '${relRoot(reviewPath)}'.`
    );
  }
  if (changedWithCitations.length > CAP) {
    addWarn(
      reviewPath,
      1,
      'Source Drift',
      `…and ${changedWithCitations.length - CAP} more changed file(s) with citations (full list in '${relRoot(reviewPath)}').`
    );
  }
  addWarn(
    reviewPath,
    1,
    'Source Drift',
    `Source tree drifted since the manifest: ${d.modified.length} modified, ${d.added.length} added, ` +
      `${d.deleted.length} deleted; ${affectedTotal} JS citation(s) may be stale. Review '${relRoot(reviewPath)}', ` +
      `then re-baseline with --update-source-manifest.`
  );
  trackingSummary =
    ` Source drift: ${d.modified.length + d.added.length + d.deleted.length} changed file(s); ` +
    `${affectedTotal} stale citation(s). Review list: '${relRoot(reviewPath)}'.`;
}

// --- Report ---
const formatItem = (level, item) =>
  `${level.padEnd(5)} [${item.rule}] ${rel(item.file)}:${item.line} — ${item.msg}`;

for (const e of errors) console.error(formatItem('ERROR', e));
for (const w of warnings) console.warn(formatItem('WARN', w));

const verifySummary = sourceIndex
  ? ` Verified ${totalVerifiedCitations} C# citation(s) against ${sourceIndex.all.length} file(s) in '${rel(sourceDir)}'.`
  : '';

console.log(
  `\nAudited ${allFiles.length} JS file(s): ${errors.length} error(s), ${warnings.length} warning(s).${verifySummary}${trackingSummary}`
);

if (errors.length > 0 || (strict && warnings.length > 0)) {
  process.exit(1);
}
