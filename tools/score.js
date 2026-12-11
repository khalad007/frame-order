// Usage: node tools/score.js <truth.json> <answerFile>
// The answer lists one filename per line. Blank lines are ignored.

import { readFile } from 'node:fs/promises';

function score(order) {
  if (order.length < 2) {
    // With no pairs to disagree, both orders are a perfect match.
    return { adjacent: 1, directed: 1, tau: 1 };
  }

  const positions = new Array(order.length);
  // A Fenwick tree counts previously seen ranks in O(log n) per frame.
  const counts = new Uint32Array(order.length + 1);
  let inversions = 0;
  for (const [position, rank] of order.entries()) {
    positions[rank] = position;
    let smaller = 0;
    for (let i = rank; i > 0; i -= i & -i) {
      smaller += counts[i];
    }
    inversions += position - smaller;
    for (let i = rank + 1; i < counts.length; i += i & -i) {
      counts[i]++;
    }
  }

  let adjacent = 0;
  let directed = 0;
  for (let rank = 1; rank < positions.length; rank++) {
    const distance = positions[rank] - positions[rank - 1];
    if (Math.abs(distance) === 1) adjacent++;
    if (distance === 1) directed++;
  }

  const consecutivePairs = order.length - 1;
  const allPairs = order.length * consecutivePairs / 2;
  return {
    adjacent: adjacent / consecutivePairs,
    directed: directed / consecutivePairs,
    tau: 1 - 2 * inversions / allPairs,
  };
}

function printScore(label, metrics) {
  console.log(label);
  console.log(`Adjacent accuracy: ${metrics.adjacent}`);
  console.log(`Directed adjacent accuracy: ${metrics.directed}`);
  console.log(`Kendall tau: ${metrics.tau}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/score.js <truth.json> <answerFile>');
  }

  const [truthText, answerText] = await Promise.all(args.map((file) => readFile(file, 'utf8')));
  const truth = JSON.parse(truthText);
  if (!Array.isArray(truth) || truth.some((name) => typeof name !== 'string' || !name.trim())) {
    throw new Error('Truth must be a JSON array of nonempty filenames.');
  }
  const ranks = new Map(truth.map((name, rank) => [name, rank]));
  if (ranks.size !== truth.length) {
    throw new Error('Truth contains duplicate filenames.');
  }

  const seen = new Set();
  const extras = new Set();
  const duplicates = new Set();
  const order = [];
  for (const line of answerText.split(/\r?\n/)) {
    const name = line.trim();
    if (!name) continue;
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
    if (ranks.has(name)) order.push(ranks.get(name));
    else extras.add(name);
  }

  const missing = truth.filter((name) => !seen.has(name));
  const problems = [
    ['Missing filenames', missing],
    ['Extra filenames', [...extras]],
    ['Duplicate filenames', [...duplicates]],
  ].filter(([, names]) => names.length > 0);
  if (problems.length > 0) {
    throw new Error(problems.map(([label, names]) => `${label}: ${JSON.stringify(names)}`).join('\n'));
  }

  const answer = score(order);
  const reverse = score(order.reverse());
  printScore('Answer', answer);
  printScore('Reversed answer', reverse);
  // Higher tau means fewer pairwise disagreements with the truth.
  const best = answer.tau === reverse.tau ? 'tie' : answer.tau > reverse.tau ? 'answer' : 'reverse';
  console.log(`Best direction (by Kendall tau): ${best}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
