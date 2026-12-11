// Usage: node tools/segcheck.js <truth.json> <framesDir>

import { buildDistances } from '../src/distance.js';
import { detectSegments } from '../src/segments.js';
import { greedyPath, improvePath } from '../src/solve.js';
import { loadTruthFrames, splitTruth } from './truth_segments.js';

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
  const { frames, truthOrder } = await loadTruthFrames(...args);

  const count = frames.length;
  const matrix = buildDistances(frames);
  const dist = (a, b) => matrix[a * count + b];
  const path = greedyPath(matrix, count);
  improvePath(path, matrix);

  const truthSegments = splitTruth(frames, truthOrder, dist);
  const detectedSegments = detectSegments(path, dist);
  printSegments('True segments', truthSegments);
  printSegments('Detected segments', detectedSegments);
  printPurity(truthSegments, detectedSegments, count);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
