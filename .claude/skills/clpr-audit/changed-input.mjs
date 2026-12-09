#!/usr/bin/env node
/**
 * Cut the audit input to what changed since the last clean audit.
 *
 * Run after `kse audit-input` (in explainer/) and `repo-input.mjs` (here), from the repository root:
 *
 *   node .claude/skills/clpr-audit/changed-input.mjs            # keep only changed inputs in _GROUPS.json
 *   node .claude/skills/clpr-audit/changed-input.mjs --all      # keep every input, still list what changed
 *   node .claude/skills/clpr-audit/changed-input.mjs --record   # after a clean audit: store every input's hash
 *
 * An input is changed when its text differs from the recorded hash: its site text was edited (committed or
 * not) or a passage it cites changed at the pins. The "Pinned commits:" line is left out of the hash, so a
 * re-pin alone does not mark every input. With no record, every input is changed.
 * Options for tests: --dir <audit-input folder>, --state <record file>.
 * Exit codes: 0 ok, 1 an error (missing folder, bad record).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? resolve(args[args.indexOf(name) + 1]) : fallback);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const inputDir = option('--dir', join(root, 'explainer/.upstream/audit-input'));
const statePath = option('--state', join(root, 'explainer/.upstream/audit-recorded.json'));

function fail(message) {
  console.error(`changed-input: ${message}`);
  process.exit(1);
}

if (!existsSync(inputDir)) fail(`${inputDir} is missing; run kse audit-input and repo-input.mjs first`);

function hashOf(file) {
  const text = readFileSync(join(inputDir, file), 'utf8')
    .split('\n')
    .filter((line) => !line.startsWith('Pinned commits:'))
    .join('\n');
  return createHash('sha256').update(text).digest('hex');
}

const inputs = readdirSync(inputDir).filter((f) => f.endsWith('.md') && !f.startsWith('_')).sort();
const current = Object.fromEntries(inputs.map((f) => [f, hashOf(f)]));

if (args.includes('--record')) {
  writeFileSync(statePath, JSON.stringify({ recorded: new Date().toISOString().slice(0, 10), hashes: current }, null, 2) + '\n');
  console.log(`changed-input: recorded ${inputs.length} input hashes in ${statePath}`);
  process.exit(0);
}

let recorded = {};
if (existsSync(statePath)) {
  try {
    recorded = JSON.parse(readFileSync(statePath, 'utf8')).hashes ?? {};
  } catch (error) {
    fail(`${statePath} is not valid JSON (${error.message}); delete it to audit everything`);
  }
}
const changed = inputs.filter((f) => recorded[f] !== current[f]);
const kept = args.includes('--all') ? inputs : changed;

// _GROUPS.json is cut in place, so the full grouping is kept in _GROUPS.full.json for a second run.
const groupsPath = join(inputDir, '_GROUPS.json');
const fullPath = join(inputDir, '_GROUPS.full.json');
const coversAll = (groups) => inputs.every((f) => groups.some((group) => group.includes(f)));
if (existsSync(groupsPath)) {
  let full = JSON.parse(readFileSync(groupsPath, 'utf8'));
  if (coversAll(full)) writeFileSync(fullPath, JSON.stringify(full, null, 2) + '\n');
  else if (existsSync(fullPath) && coversAll(JSON.parse(readFileSync(fullPath, 'utf8')))) full = JSON.parse(readFileSync(fullPath, 'utf8'));
  else fail('_GROUPS.json does not list every input; re-run kse audit-input and repo-input.mjs');
  const keep = new Set(kept);
  const groups = full.map((group) => group.filter((f) => keep.has(f))).filter((group) => group.length);
  writeFileSync(groupsPath, JSON.stringify(groups, null, 2) + '\n');
}
writeFileSync(join(inputDir, '_CHANGED.json'), JSON.stringify(changed, null, 2) + '\n');

const since = existsSync(statePath) ? 'since the last recorded audit' : 'with no recorded audit';
console.log(`changed-input: ${changed.length} of ${inputs.length} inputs changed ${since}; ${kept.length} kept in _GROUPS.json`);
for (const f of changed) console.log(`  ${f}`);
