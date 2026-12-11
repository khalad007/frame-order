import { performance } from 'node:perf_hooks';
import { buildDistances } from './distance.js';
import { DENSE_FRAME_LIMIT, loadFrames } from './load.js';
import { detectSegments } from './segments.js';
import { findRoot } from './union_find.js';

export function greedyPath(distances, count) {
  if (count <= 1) return count === 0 ? [] : [0];

  // Store each edge as an index into the matrix to avoid allocating per-edge objects.
  const edges = new Uint32Array(count * (count - 1) / 2);
  let index = 0;
  for (let a = 0; a < count; a++) {
    for (let b = a + 1; b < count; b++) {
      edges[index++] = a * count + b;
    }
  }
  edges.sort((a, b) => distances[a] - distances[b] || a - b);

  const parents = Int32Array.from({ length: count }, (_, vertex) => vertex);
  const degrees = new Uint8Array(count);
  const neighbors = new Int32Array(count * 2).fill(-1);
  let accepted = 0;
  for (const edge of edges) {
    const a = Math.floor(edge / count);
    const b = edge % count;
    if (degrees[a] === 2 || degrees[b] === 2) continue;

    const rootA = findRoot(parents, a);
    const rootB = findRoot(parents, b);
    if (rootA === rootB) continue;

    parents[rootB] = rootA;
    neighbors[a * 2 + degrees[a]++] = b;
    neighbors[b * 2 + degrees[b]++] = a;
    // With every pair available, the endpoints of distinct fragments can always join.
    if (++accepted === count - 1) break;
  }

  const path = [];
  let previous = -1;
  let vertex = degrees.indexOf(1);
  while (vertex !== -1) {
    path.push(vertex);
    const first = neighbors[vertex * 2];
    const next = first === previous ? neighbors[vertex * 2 + 1] : first;
    previous = vertex;
    vertex = next;
  }
  return path;
}

export function improvePath(path, distances, budgetMs = 20_000) {
  const count = path.length;
  const deadline = performance.now() + budgetMs;
  let improved;
  do {
    improved = false;
    for (let start = 0; start < count - 1; start++) {
      if (performance.now() >= deadline) return false;
      const before = start === 0 ? -1 : path[start - 1] * count;
      for (let end = start + 1; end < count; end++) {
        const first = path[start];
        const last = path[end];
        let removed = 0;
        let added = 0;
        // Reversing a segment changes only the edges at its boundaries.
        if (before !== -1) {
          removed += distances[before + first];
          added += distances[before + last];
        }
        if (end + 1 < count) {
          const after = path[end + 1] * count;
          removed += distances[after + last];
          added += distances[after + first];
        }
        if (added < removed) {
          for (let left = start, right = end; left < right; left++, right--) {
            const vertex = path[left];
            path[left] = path[right];
            path[right] = vertex;
          }
          improved = true;
        }
      }
    }
  } while (improved);
  return true;
}

function logTiming(stage, start) {
  console.error(`${stage}: ${((performance.now() - start) / 1000).toFixed(3)} s`);
}

function solveDense(frames) {
  let start = performance.now();
  const distances = buildDistances(frames);
  logTiming('Pairwise distances', start);

  start = performance.now();
  const path = greedyPath(distances, frames.length);
  logTiming('Greedy path', start);

  start = performance.now();
  const converged = improvePath(path, distances);
  logTiming(converged ? '2-opt' : '2-opt (time budget reached)', start);

  return { path, dist: (a, b) => distances[a * frames.length + b] };
}

export async function run(directory, names) {
  const start = performance.now();
  const { frames, failed } = await loadFrames(directory, names);
  logTiming('Decode and extract features', start);

  const sparse = frames.length > DENSE_FRAME_LIMIT;
  console.error(`Solver mode: ${sparse ? 'sparse' : 'dense'} (${frames.length} frames)`);
  const { path, dist } = sparse
    ? (await import('./sparse.js')).solveSparse(frames, logTiming)
    : solveDense(frames);
  const segments = detectSegments(path, dist);
  console.error(`Segments: ${segments.length} (lengths: ${segments.map((segment) => segment.length).join(', ')})`);

  const orderedNames = path.map((index) => frames[index].name).concat(failed);
  if (orderedNames.length > 0) process.stdout.write(`${orderedNames.join('\n')}\n`);
}
