// Usage: node tools/compare_cost.js <truth.json> <answerFile> <framesDir>
// Edge listings use zero-based true indices and include both filenames.

import { readFile } from 'node:fs/promises';
import { buildDistances } from '../src/distance.js';
import { loadFrames } from '../src/load.js';

function pathCost(order, matrix, count) {
  const edges = [];
  let total = 0;
  for (let index = 1; index < order.length; index++) {
    const from = order[index - 1];
    const to = order[index];
    const distance = matrix[from * count + to];
    total += distance;
    edges.push({ from, to, distance });
  }
  edges.sort((a, b) => b.distance - a.distance);
  return { total, largest: edges.slice(0, 5) };
}

function printEdges(label, edges, names) {
  console.log(`\n${label} largest edges (up to 5)`);
  console.log('True indices\tFrom filename\tTo filename\tDistance');
  for (const { from, to, distance } of edges) {
    console.log(`${from} to ${to}\t${names[from]}\t${names[to]}\t${distance}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 3 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/compare_cost.js <truth.json> <answerFile> <framesDir>');
  }
  const [truthPath, answerPath, framesDir] = args;
  const [truthText, answerText] = await Promise.all([
    readFile(truthPath, 'utf8'),
    readFile(answerPath, 'utf8'),
  ]);
  const truth = JSON.parse(truthText);
  if (!Array.isArray(truth) || truth.some((name) => typeof name !== 'string' || !name.trim())) {
    throw new Error('Truth must be a JSON array of nonempty filenames.');
  }
  const indices = new Map(truth.map((name, index) => [name, index]));
  if (indices.size !== truth.length) throw new Error('Truth contains duplicate filenames.');

  const answer = [];
  const seen = new Set();
  for (const line of answerText.split(/\r?\n/)) {
    const name = line.trim();
    if (!name) continue;
    if (!indices.has(name)) throw new Error(`Extra answer filename: ${JSON.stringify(name)}`);
    if (seen.has(name)) throw new Error(`Duplicate answer filename: ${JSON.stringify(name)}`);
    seen.add(name);
    answer.push(indices.get(name));
  }
  const missing = truth.filter((name) => !seen.has(name));
  if (missing.length) throw new Error(`Missing answer filenames: ${JSON.stringify(missing)}`);

  const { frames } = await loadFrames(framesDir);
  const byName = new Map(frames.map((frame) => [frame.name, frame]));
  const unavailable = truth.filter((name) => !byName.has(name));
  if (unavailable.length) {
    throw new Error(`Missing or unreadable truth frames: ${JSON.stringify(unavailable)}`);
  }

  const matrix = buildDistances(truth.map((name) => byName.get(name)));
  const truthCost = pathCost([...indices.values()], matrix, truth.length);
  const answerCost = pathCost(answer, matrix, truth.length);
  const ratio = answerCost.total / truthCost.total;
  console.log(`Truth total: ${truthCost.total}`);
  console.log(`Answer total: ${answerCost.total}`);
  console.log(`Ratio (answer/truth): ${Number.isNaN(ratio) ? 'N/A' : ratio}`);
  console.log(answerCost.total - truthCost.total > truthCost.total * 0.001
    ? 'OPTIMIZER: truth is cheaper than our path'
    : 'DISTANCE: our path is as cheap as or cheaper than truth');

  printEdges('Truth', truthCost.largest, truth);
  printEdges('Answer', answerCost.largest, truth);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
