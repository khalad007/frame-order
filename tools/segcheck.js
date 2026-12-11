// Usage: node tools/segcheck.js <truth.json> <framesDir>

import { readFile } from 'node:fs/promises';
import { buildDistances } from '../src/distance.js';
import { loadFrames } from '../src/load.js';
import { detectSegments } from '../src/segments.js';
import { greedyPath, improvePath } from '../src/solve.js';

function printSegments(label, segments) {
  console.log(`${label}: ${segments.length} (lengths: ${segments.map((segment) => segment.length).join(', ')})`);
}

function printPurity(truthSegments, detectedSegments, frameCount) {
  const trueLabels = new Int32Array(frameCount);
  for (const [label, segment] of truthSegments.entries()) {
    for (const frame of segment) trueLabels[frame] = label;
  }

  let totalMatching = 0;
  for (const [index, segment] of detectedSegments.entries()) {
    const counts = new Map();
    let mostCommon = 0;
    for (const frame of segment) {
      const label = trueLabels[frame];
      const count = (counts.get(label) ?? 0) + 1;
      counts.set(label, count);
      mostCommon = Math.max(mostCommon, count);
    }
    totalMatching += mostCommon;
    const purity = segment.length ? mostCommon / segment.length : 'N/A';
    console.log(`Detected segment ${index + 1} purity: ${purity}`);
  }
  console.log(`Overall frame-weighted purity: ${frameCount ? totalMatching / frameCount : 'N/A'}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/segcheck.js <truth.json> <framesDir>');
  }
  const [truthPath, framesDir] = args;
  const truth = JSON.parse(await readFile(truthPath, 'utf8'));
  if (!Array.isArray(truth) || truth.some((name) => typeof name !== 'string' || !name.trim())) {
    throw new Error('Truth must be a JSON array of nonempty filenames.');
  }
  const truthNames = new Set(truth);
  if (truthNames.size !== truth.length) throw new Error('Truth contains duplicate filenames.');

  const { frames, failed } = await loadFrames(framesDir);
  const indices = new Map(frames.map((frame, index) => [frame.name, index]));
  const missing = truth.filter((name) => !indices.has(name));
  const extra = [...indices.keys(), ...failed].filter((name) => !truthNames.has(name));
  const problems = [];
  if (missing.length) problems.push(`Missing or unreadable truth frames: ${JSON.stringify(missing)}`);
  if (extra.length) problems.push(`Extra frames: ${JSON.stringify(extra)}`);
  if (problems.length) throw new Error(problems.join('\n'));

  const count = frames.length;
  const matrix = buildDistances(frames);
  const dist = (a, b) => matrix[a * count + b];
  const path = greedyPath(matrix, count);
  improvePath(path, matrix);

  const truthSegments = detectSegments(truth.map((name) => indices.get(name)), dist);
  const detectedSegments = detectSegments(path, dist);
  printSegments('True segments', truthSegments);
  printSegments('Detected segments', detectedSegments);
  printPurity(truthSegments, detectedSegments, count);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
