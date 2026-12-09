#!/usr/bin/env node
/**
 * Leave a trace when a sync finds nothing: set lastChecked in sources.json to today, but only after
 * confirming against upstream that no pinned repository has moved.
 *
 *   node .claude/skills/clpr-sync/mark-checked.mjs     # fetches with `kse sync-upstream --json` in explainer/
 *
 * Options for tests: --json-file <saved sync-upstream --json output>, --sources <sources.json>.
 * Exit codes: 0 lastChecked written, 1 a repository moved (nothing written: run the sync), 2 an error.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? resolve(args[args.indexOf(name) + 1]) : undefined);
const explainer = resolve(dirname(fileURLToPath(import.meta.url)), '../../../explainer');
const sourcesPath = option('--sources') ?? join(explainer, 'src/data/sources.json');

function fail(message) {
  console.error(`mark-checked: ${message}`);
  process.exit(2);
}

let output;
try {
  const jsonFile = option('--json-file');
  output = jsonFile
    ? readFileSync(jsonFile, 'utf8')
    : execFileSync('pnpm', ['exec', 'kse', 'sync-upstream', '--json'], { cwd: explainer, encoding: 'utf8' });
} catch (error) {
  fail(`could not read the upstream state (${error.message})`);
}

let report;
try {
  report = JSON.parse(output.slice(output.indexOf('{')));
} catch (error) {
  fail(`sync-upstream --json output is not JSON (${error.message})`);
}
if (!Array.isArray(report.results) || !report.results.length) fail('sync-upstream --json listed no repositories');

const moved = report.results.filter((r) => r.changed);
if (moved.length) {
  console.error(`mark-checked: ${moved.map((r) => r.id).join(', ')} moved; run the sync instead. lastChecked not written.`);
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const sources = JSON.parse(readFileSync(sourcesPath, 'utf8'));
const ordered = {};
for (const [key, value] of Object.entries(sources)) {
  if (key === 'lastChecked') continue;
  ordered[key] = value;
  if (key === 'lastSynced') ordered.lastChecked = today;
}
if (!('lastChecked' in ordered)) ordered.lastChecked = today;
writeFileSync(sourcesPath, JSON.stringify(ordered, null, 2) + '\n');
console.log(`mark-checked: all ${report.results.length} pins match upstream; lastChecked = ${today}`);
