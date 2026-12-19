#!/usr/bin/env node
/**
 * Change tracker: lists git commits that are not yet recorded in CHANGELOG.md
 * (commits made after the last commit that touched CHANGELOG.md).
 *
 *   npm run changelog            -> show unrecorded commits
 *   npm run changelog -- --write -> add them as bullets under [Unreleased] › ### Changed
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const file = path.join(root, 'CHANGELOG.md');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

let last;
try { last = git('log', '-1', '--format=%H', '--', 'CHANGELOG.md'); } catch { console.error('Not a git repository.'); process.exit(1); }
const range = last ? `${last}..HEAD` : 'HEAD';
const commits = git('log', range, '--no-merges', '--format=%h\x1f%ad\x1f%s', '--date=short').split('\n').filter(Boolean)
  .map((l) => { const [hash, date, subject] = l.split('\x1f'); return { hash, date, subject }; });

if (!commits.length) { console.log('✔ CHANGELOG.md is up to date – every commit is recorded.'); process.exit(0); }
console.log(`${commits.length} commit(s) not yet in CHANGELOG.md:\n`);
commits.forEach((c) => console.log(`  ${c.hash}  ${c.date}  ${c.subject}`));

if (!process.argv.includes('--write')) {
  console.log('\nRun `npm run changelog -- --write` to add them under [Unreleased], then edit the wording.');
  process.exit(0);
}

let md = fs.readFileSync(file, 'utf8');
if (!/^## \[Unreleased\]/m.test(md)) md = md.replace(/^## \[/m, '## [Unreleased]\n\n## [');
const start = md.search(/^## \[Unreleased\]/m);
const next = md.slice(start + 1).search(/^## \[/m);
const end = next === -1 ? md.length : start + 1 + next;
const bullets = commits.map((c) => `- ${c.subject} (${c.hash})`).join('\n');
let section = md.slice(start, end);
if (/^### Changed[ \t]*$/m.test(section)) section = section.replace(/^### Changed[ \t]*\r?\n/m, (h) => `${h}${bullets}\n`);
else section = section.replace(/\s*$/, `\n\n### Changed\n${bullets}\n\n`);
fs.writeFileSync(file, md.slice(0, start) + section + md.slice(end));
console.log('\n✔ Added to CHANGELOG.md under [Unreleased] › Changed – review the wording before committing.');
