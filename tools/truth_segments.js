import { readFile } from 'node:fs/promises';
import { getDistanceMeasure } from '../src/distance.js';
import { loadFrames } from '../src/load.js';
import { detectSegments } from '../src/segments.js';

export async function loadTruthFrames(truthPath, framesDir) {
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
  return { frames, truthOrder: truth.map((name) => indices.get(name)) };
}

export function featureDistance(frames) {
  const measure = getDistanceMeasure();
  // Match the precision of the solver's Float32 distance matrix.
  return (a, b) => Math.fround(measure(frames[a].features, frames[b].features));
}

export function splitTruth(frames, truthOrder, dist = featureDistance(frames)) {
  return detectSegments(truthOrder, dist);
}
