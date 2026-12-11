// Usage: node tools/diagnose.js <truth.json> <answerFile> <framesDir>
// Answer positions and true indices are zero-based. Singletons count as + runs.

import { readFile } from 'node:fs/promises';
import { buildDistances } from '../src/distance.js';
import { loadFrames } from '../src/load.js';

function readOrder(truth, answerText) {
  if (!Array.isArray(truth) || truth.some((name) => typeof name !== 'string' || !name.trim())) {
    throw new Error('Truth must be a JSON array of nonempty filenames.');
  }
  const indices = new Map(truth.map((name, index) => [name, index]));
  if (indices.size !== truth.length) throw new Error('Truth contains duplicate filenames.');

  const seen = new Set();
  const order = [];
  for (const line of answerText.split(/\r?\n/)) {
    const name = line.trim();
    if (!name) continue;
    if (!indices.has(name)) throw new Error(`Extra answer filename: ${JSON.stringify(name)}`);
    if (seen.has(name)) throw new Error(`Duplicate answer filename: ${JSON.stringify(name)}`);
    seen.add(name);
    order.push(indices.get(name));
  }
  const missing = truth.filter((name) => !seen.has(name));
  if (missing.length) throw new Error(`Missing answer filenames: ${JSON.stringify(missing)}`);
  return order;
}

function findRuns(order) {
  const runs = [];
  for (let start = 0; start < order.length;) {
    let end = start;
    const step = order[start + 1] - order[start];
    const direction = step === -1 ? -1 : 1;
    while (end + 1 < order.length && order[end + 1] - order[end] === direction) end++;
    runs.push({ start, end, direction, length: end - start + 1 });
    start = end + 1;
  }
  return runs;
}

function printRuns(runs, order) {
  console.log('Runs table (zero-based positions and indices, singletons count as +)');
  console.log('Run\tAnswer positions\tTrue indices\tDirection\tLength');
  let plusRuns = 0;
  let plusFrames = 0;
  let longest = 0;
  for (const [index, run] of runs.entries()) {
    const { start, end, direction, length } = run;
    const sign = direction === 1 ? '+' : '-';
    console.log(`${index + 1}\t${start} to ${end}\t${order[start]} to ${order[end]}\t${sign}\t${length}`);
    if (direction === 1) {
      plusRuns++;
      plusFrames += length;
    }
    longest = Math.max(longest, length);
  }
  console.log(`Number of runs: ${runs.length}`);
  console.log(`Runs by direction: + ${plusRuns}, - ${runs.length - plusRuns}`);
  console.log(`Longest run length: ${longest}`);
  console.log(`Frames by direction: + ${plusFrames}, - ${order.length - plusFrames}`);
}

function neighborRank(from, to, count, distance) {
  const targetDistance = distance(from, to);
  // Equally distant frames share a rank.
  let rank = 1;
  for (let candidate = 0; candidate < count; candidate++) {
    if (candidate !== from && distance(from, candidate) < targetDistance) rank++;
  }
  return rank;
}

function percentile(sorted, fraction) {
  if (!sorted.length) return null;
  const position = fraction * (sorted.length - 1);
  const lower = Math.floor(position);
  return sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower);
}

function printReport(order, matrix) {
  const count = order.length;
  const distance = (a, b) => matrix[a * count + b];
  const runs = findRuns(order);
  printRuns(runs, order);

  const junctions = runs.slice(1).map((run) => [order[run.start - 1], order[run.start]]);
  console.log('\nJunctions');
  console.log('True indices\tDistance');
  for (const [a, b] of junctions) console.log(`${a} to ${b}\t${distance(a, b)}`);

  const positions = new Int32Array(count);
  for (const [position, index] of order.entries()) positions[index] = position;
  const trueLinks = [];
  console.log('\nMissed true links');
  console.log('True indices\tDistance\tRank from first\tRank from second');
  for (let a = 0; a + 1 < count; a++) {
    const b = a + 1;
    const linkDistance = distance(a, b);
    trueLinks.push(linkDistance);
    if (Math.abs(positions[a] - positions[b]) === 1) continue;
    const rankA = neighborRank(a, b, count, distance);
    const rankB = neighborRank(b, a, count, distance);
    console.log(`${a} to ${b}\t${linkDistance}\t${rankA}\t${rankB}`);
  }

  const sorted = trueLinks.toSorted((a, b) => a - b);
  const median = percentile(sorted, 0.5);
  const deviations = sorted.map((value) => Math.abs(value - median)).sort((a, b) => a - b);
  const threshold = median === null ? Infinity : median + 6 * percentile(deviations, 0.5);
  const cuts = new Set();
  console.log('\nLikely cuts');
  console.log('True indices\tDistance');
  for (const [index, value] of trueLinks.entries()) {
    if (value <= threshold) continue;
    cuts.add(index);
    console.log(`${index} to ${index + 1}\t${value}`);
  }

  const matchingJunctions = junctions.filter(([a, b]) => {
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    for (let start = low - 1; start <= low + 1; start++) {
      if (cuts.has(start) && Math.abs(high - (start + 1)) <= 1) return true;
    }
    return false;
  }).length;
  console.log(`Junctions matching a likely cut (both endpoints within 1 index): ${matchingJunctions} of ${junctions.length}`);

  console.log('\nDistance summary');
  console.log(`Median: ${median ?? 'N/A'}`);
  console.log(`90th percentile: ${percentile(sorted, 0.9) ?? 'N/A'}`);
  console.log(`Maximum: ${sorted.at(-1) ?? 'N/A'}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 3 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/diagnose.js <truth.json> <answerFile> <framesDir>');
  }
  const [truthPath, answerPath, framesDir] = args;
  const [truthText, answerText] = await Promise.all([
    readFile(truthPath, 'utf8'),
    readFile(answerPath, 'utf8'),
  ]);
  const truth = JSON.parse(truthText);
  const order = readOrder(truth, answerText);
  const { frames } = await loadFrames(framesDir);
  const byName = new Map(frames.map((frame) => [frame.name, frame]));
  const unavailable = truth.filter((name) => !byName.has(name));
  if (unavailable.length) {
    throw new Error(`Missing or unreadable truth frames: ${JSON.stringify(unavailable)}`);
  }
  printReport(order, buildDistances(truth.map((name) => byName.get(name))));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
