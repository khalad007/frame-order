const MIN_GAP_RATIO = 2.0;
const MIN_MEDIAN_MULTIPLIER = 8;
const MAX_CUT_FRACTION = 0.05;
const EPSILON = 1e-12;

export function detectSegments(path, dist) {
  if (path.length < 3) return [path.slice()];

  const edges = [];
  for (let index = 0; index + 1 < path.length; index++) {
    edges.push({ index, length: dist(path[index], path[index + 1]) });
  }
  edges.sort((a, b) => b.length - a.length || a.index - b.index);
  const middle = (edges.length - 1) / 2;
  const median = (edges[Math.floor(middle)].length + edges[Math.ceil(middle)].length) / 2;
  const limit = Math.max(1, Math.floor(MAX_CUT_FRACTION * edges.length));

  let cutCount = 0;
  let bestRatio = 0;
  for (let j = 1; j <= limit; j++) {
    const length = edges[j - 1].length;
    const ratio = length / Math.max(edges[j].length, EPSILON);
    if (ratio >= MIN_GAP_RATIO && length >= MIN_MEDIAN_MULTIPLIER * median && ratio > bestRatio) {
      cutCount = j;
      bestRatio = ratio;
    }
  }

  const cuts = edges.slice(0, cutCount).map(({ index }) => index + 1).sort((a, b) => a - b);
  const segments = [];
  let start = 0;
  for (const end of cuts) {
    segments.push(path.slice(start, end));
    start = end;
  }
  segments.push(path.slice(start));
  return segments;
}
