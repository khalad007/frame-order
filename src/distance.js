export function buildDistances(frames) {
  const count = frames.length;
  const distances = new Float32Array(count * count);
  for (let a = 0; a < count; a++) {
    const left = frames[a].features;
    for (let b = a + 1; b < count; b++) {
      const right = frames[b].features;
      let total = 0;
      for (let i = 0; i < left.length; i++) {
        total += Math.abs(left[i] - right[i]);
      }
      const distance = total / left.length;
      distances[a * count + b] = distance;
      distances[b * count + a] = distance;
    }
  }
  return distances;
}
