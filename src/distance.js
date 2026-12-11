export function getDistanceMode() {
  const mode = process.env.DIST_MODE ?? 'l1';
  if (mode !== 'l1' && mode !== 'l2') {
    throw new Error(`Unknown DIST_MODE ${JSON.stringify(mode)}. Expected l1 or l2.`);
  }
  return mode;
}

function meanAbsolute(left, right) {
  let total = 0;
  for (let i = 0; i < left.length; i++) {
    total += Math.abs(left[i] - right[i]);
  }
  return total / left.length;
}

function euclidean(left, right) {
  let total = 0;
  for (let i = 0; i < left.length; i++) {
    const delta = left[i] - right[i];
    total += delta * delta;
  }
  return Math.sqrt(total);
}

export function getDistanceMeasure() {
  return getDistanceMode() === 'l1' ? meanAbsolute : euclidean;
}

export function buildDistances(frames) {
  const measure = getDistanceMeasure();
  const count = frames.length;
  const distances = new Float32Array(count * count);
  for (let a = 0; a < count; a++) {
    const left = frames[a].features;
    for (let b = a + 1; b < count; b++) {
      const distance = measure(left, frames[b].features);
      distances[a * count + b] = distance;
      distances[b * count + a] = distance;
    }
  }
  return distances;
}
