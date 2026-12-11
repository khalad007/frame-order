import { getDistanceMeasure } from './distance.js';
import { Heap } from './heap.js';
import { improveSparsePath } from './sparse_improve.js';
import { findRoot } from './union_find.js';

const DIMENSIONS = 24;
const NEIGHBOR_COUNT = 20;

function project(frames) {
  const width = frames[0].features.length;
  const weights = new Int8Array(DIMENSIONS * width);
  let state = 0x851a46de;
  for (let i = 0; i < weights.length; i++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    weights[i] = state & 1 ? 1 : -1;
  }

  const vectors = new Float32Array(frames.length * DIMENSIONS);
  const scale = 1 / Math.sqrt(DIMENSIONS);
  for (let i = 0; i < frames.length; i++) {
    const { features, digest } = frames[i];
    const start = i * DIMENSIONS;
    if (i > 0 && digest !== undefined && digest === frames[i - 1].digest) {
      vectors.copyWithin(start, start - DIMENSIONS, start);
      continue;
    }
    for (let dimension = 0; dimension < DIMENSIONS; dimension++) {
      let sum = 0;
      const offset = dimension * width;
      for (let j = 0; j < width; j++) sum += weights[offset + j] * features[j];
      vectors[start + dimension] = sum * scale;
    }
  }
  return vectors;
}

function worstFirst(a, b) {
  return b.distance - a.distance || b.index - a.index;
}

function offer(heap, index, distance) {
  if (heap.items.length < NEIGHBOR_COUNT) heap.push({ index, distance });
  else {
    const worst = heap.peek();
    if (distance < worst.distance || (distance === worst.distance && index < worst.index)) {
      heap.replaceTop({ index, distance });
    }
  }
}

function findNeighbors(vectors, count) {
  const heaps = Array.from({ length: count }, () => new Heap(worstFirst));
  for (let a = 0; a < count; a++) {
    const left = a * DIMENSIONS;
    for (let b = a + 1; b < count; b++) {
      const right = b * DIMENSIONS;
      let distance = 0;
      for (let k = 0; k < DIMENSIONS; k++) {
        const difference = vectors[left + k] - vectors[right + k];
        distance += difference * difference;
      }
      offer(heaps[a], b, distance);
      offer(heaps[b], a, distance);
    }
  }
  return heaps;
}

function compareEdges(a, b) {
  return a.distance - b.distance || a.a - b.a || a.b - b.b;
}

function candidateGraph(frames, measure) {
  const heaps = findNeighbors(project(frames), frames.length);
  const candidates = frames.map(() => new Map());
  const edges = [];
  for (const [a, heap] of heaps.entries()) {
    for (const { index: b } of heap.items) {
      if (candidates[a].has(b)) continue;
      const distance = Math.fround(measure(frames[a].features, frames[b].features));
      candidates[a].set(b, distance);
      candidates[b].set(a, distance);
      edges.push({ a: Math.min(a, b), b: Math.max(a, b), distance });
    }
  }
  edges.sort(compareEdges);
  return { candidates, edges };
}

function joinFragments(endpoints, degrees, parents, compactDistance, link) {
  const heap = new Heap(compareEdges);
  const active = new Set(endpoints);
  // Endpoint pairs can only become ineligible as fragments merge. Cache the
  // nearest higher-index partner per endpoint and refresh it when needed.
  function nearest(a) {
    const root = findRoot(parents, a);
    let b = -1;
    let distance = Infinity;
    for (const other of active) {
      if (other <= a || findRoot(parents, other) === root) continue;
      const candidate = compactDistance(a, other);
      if (candidate < distance) {
        b = other;
        distance = candidate;
        if (distance === 0) break;
      }
    }
    if (b !== -1) heap.push({ a, b, distance });
  }

  for (const endpoint of endpoints) nearest(endpoint);
  for (let edge = heap.pop(); edge; edge = heap.pop()) {
    const { a, b } = edge;
    if (!active.has(a)) continue;
    if (!active.has(b) || findRoot(parents, a) === findRoot(parents, b)) {
      nearest(a);
      continue;
    }
    link(a, b);
    if (degrees[a] === 2) active.delete(a);
    else nearest(a);
    if (degrees[b] === 2) active.delete(b);
  }
}

function greedySparsePath(count, edges, compactDistance) {
  if (count < 2) return count ? [0] : [];
  const parents = Int32Array.from({ length: count }, (_, index) => index);
  const degrees = new Uint8Array(count);
  const links = new Int32Array(count * 2).fill(-1);
  let remaining = count - 1;
  function link(a, b) {
    parents[findRoot(parents, b)] = findRoot(parents, a);
    links[a * 2 + degrees[a]++] = b;
    links[b * 2 + degrees[b]++] = a;
    remaining--;
  }
  for (const { a, b } of edges) {
    if (degrees[a] === 2 || degrees[b] === 2 || findRoot(parents, a) === findRoot(parents, b)) continue;
    link(a, b);
    if (!remaining) break;
  }
  if (remaining) {
    const endpoints = [];
    for (let i = 0; i < count; i++) {
      if (degrees[i] < 2) endpoints.push(i);
    }
    joinFragments(endpoints, degrees, parents, compactDistance, link);
  }
  if (remaining) throw new Error('Could not join sparse path fragments');

  const path = [];
  let previous = -1;
  for (let current = degrees.indexOf(1); current !== -1;) {
    path.push(current);
    const first = links[current * 2];
    const next = first === previous ? links[current * 2 + 1] : first;
    previous = current;
    current = next;
  }
  return path;
}

export function solveSparse(frames, logTiming) {
  const measure = getDistanceMeasure();
  const compactDistance = (a, b) => measure(frames[a].compact, frames[b].compact);
  let start = performance.now();
  const { candidates, edges } = candidateGraph(frames, measure);
  logTiming('Sparse candidate distances', start);

  start = performance.now();
  const path = greedySparsePath(frames.length, edges, compactDistance);
  logTiming('Sparse greedy path and fragment joins', start);

  start = performance.now();
  const converged = improveSparsePath(path, candidates);
  logTiming(converged ? 'Sparse 2-opt and Or-opt' : 'Sparse 2-opt and Or-opt (time budget reached)', start);
  return { path, dist: compactDistance };
}
