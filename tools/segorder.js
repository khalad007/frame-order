// Usage: node tools/segorder.js <truth.json> <framesDir>

import { buildDistances } from '../src/distance.js';
import { loadTruthFrames, splitTruth } from './truth_segments.js';

const MAX_SEGMENTS = 9;
const RANDOM_TRIALS = 1000;

function bestArrangement(segments, frames) {
  const endpoints = segments.flatMap((segment) => [frames[segment[0]], frames[segment.at(-1)]]);
  const endpointCount = endpoints.length;
  const distances = buildDistances(endpoints);
  const maskCount = 1 << segments.length;
  const costs = new Float64Array(maskCount * endpointCount).fill(Infinity);
  const previous = new Int16Array(costs.length).fill(-1);

  // State is the subset of visited segments and the entry endpoint of the last segment.
  for (let entry = 0; entry < endpointCount; entry++) {
    costs[(1 << (entry >> 1)) * endpointCount + entry] = 0;
  }
  for (let mask = 1; mask < maskCount; mask++) {
    for (let entry = 0; entry < endpointCount; entry++) {
      const cost = costs[mask * endpointCount + entry];
      if (!Number.isFinite(cost)) continue;
      for (let next = 0; next < endpointCount; next++) {
        const bit = 1 << (next >> 1);
        if (mask & bit) continue;
        const state = (mask | bit) * endpointCount + next;
        const candidate = cost + distances[(entry ^ 1) * endpointCount + next];
        if (candidate < costs[state]) {
          costs[state] = candidate;
          previous[state] = entry;
        }
      }
    }
  }

  let mask = maskCount - 1;
  const finalRow = mask * endpointCount;
  let entry = 0;
  for (let i = 1; i < endpointCount; i++) {
    if (costs[finalRow + i] < costs[finalRow + entry]) entry = i;
  }
  const arrangement = [];
  while (entry !== -1) {
    arrangement.push(entry);
    const prior = previous[mask * endpointCount + entry];
    mask ^= 1 << (entry >> 1);
    entry = prior;
  }
  return arrangement.reverse();
}

function score(arrangement, segments) {
  let inversions = 0;
  let correctOrientations = 0;
  for (const [position, entry] of arrangement.entries()) {
    const segment = entry >> 1;
    if (entry % 2 === 0 || segments[segment].length === 1) correctOrientations++;
    for (let i = 0; i < position; i++) {
      if ((arrangement[i] >> 1) > segment) inversions++;
    }
  }
  const pairs = segments.length * (segments.length - 1) / 2;
  return { tau: 1 - 2 * inversions / pairs, correctOrientations };
}

function randomBaseline(segments) {
  let seed = 42;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }

  let tauSum = 0;
  let correctSum = 0;
  for (let trial = 0; trial < RANDOM_TRIALS; trial++) {
    const arrangement = segments.map((_, index) => index * 2 + Math.floor(random() * 2));
    for (let i = arrangement.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [arrangement[i], arrangement[j]] = [arrangement[j], arrangement[i]];
    }
    const { tau, correctOrientations } = score(arrangement, segments);
    tauSum += tau;
    correctSum += correctOrientations;
  }
  return { tau: tauSum / RANDOM_TRIALS, correctOrientations: correctSum / RANDOM_TRIALS };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/segorder.js <truth.json> <framesDir>');
  }
  const { frames, truthOrder } = await loadTruthFrames(...args);
  const segments = splitTruth(frames, truthOrder);
  if (segments.length < 3) {
    console.log('not applicable');
    return;
  }
  if (segments.length > MAX_SEGMENTS) {
    console.log(`not applicable (${segments.length} segments exceeds the limit of ${MAX_SEGMENTS})`);
    return;
  }

  const best = score(bestArrangement(segments, frames), segments);
  const baseline = randomBaseline(segments);
  console.log(`Best arrangement Kendall tau: ${best.tau}`);
  console.log(`Best arrangement correctly oriented segments: ${best.correctOrientations} of ${segments.length}`);
  console.log(`Random mean Kendall tau (${RANDOM_TRIALS} trials): ${baseline.tau}`);
  console.log(`Random mean correctly oriented segments (${RANDOM_TRIALS} trials): ${baseline.correctOrientations} of ${segments.length}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
