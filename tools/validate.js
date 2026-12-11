// Usage: node tools/validate.js <framesDir> <answerFile>

import { readdir, readFile } from 'node:fs/promises';

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/validate.js <framesDir> <answerFile>');
  }
  const [framesDir, answerFile] = args;
  const [entries, text] = await Promise.all([
    readdir(framesDir, { withFileTypes: true }),
    readFile(answerFile, 'utf8'),
  ]);
  const expected = new Set(entries
    .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && entry.name.toLowerCase().endsWith('.png'))
    .map((entry) => entry.name));
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();

  const seen = new Set();
  const extras = new Set();
  const duplicates = new Set();
  for (const name of lines) {
    if (seen.has(name)) duplicates.add(name);
    if (!expected.has(name)) extras.add(name);
    seen.add(name);
  }

  const problems = [
    ['Missing', [...expected].filter((name) => !seen.has(name))],
    ['Extra', [...extras]],
    ['Duplicate', [...duplicates]],
  ];
  if (problems.every(([, names]) => names.length === 0)) {
    console.log(`OK ${expected.size} frames`);
    return;
  }
  for (const [label, names] of problems) {
    if (names.length) console.log(`${label}: ${JSON.stringify(names.sort())}`);
  }
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
