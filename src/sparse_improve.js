const OR_OPT_MAX_LENGTH = 3;

function reverseRange(path, positions, start, end) {
  while (start < end) {
    const first = path[start];
    const last = path[end];
    path[start] = last;
    path[end] = first;
    positions[last] = start++;
    positions[first] = end--;
  }
}

function tryTwoOpt(path, positions, candidates, cost, start) {
  const before = path[start - 1];
  const first = path[start];
  const anchor = before ?? first;
  for (const neighbor of candidates[anchor].keys()) {
    const end = positions[neighbor] - (before === undefined ? 1 : 0);
    if (end <= start) continue;
    const last = path[end];
    const after = path[end + 1];
    const removed = cost(before, first) + cost(last, after);
    const added = cost(before, last) + cost(first, after);
    if (added < removed) {
      reverseRange(path, positions, start, end);
      return true;
    }
  }
  return false;
}

function tryRelocate(path, positions, cost, start, end, slot) {
  if (slot >= start && slot <= end + 1) return false;
  const before = path[start - 1];
  const first = path[start];
  const last = path[end];
  const after = path[end + 1];
  const left = path[slot - 1];
  const right = path[slot];
  const removed = cost(before, first) + cost(last, after) + cost(left, right);
  const added = cost(before, after) + cost(left, first) + cost(last, right);
  if (!(added < removed)) return false;

  const length = end - start + 1;
  const block = path.splice(start, length);
  path.splice(slot < start ? slot : slot - length, 0, ...block);
  const firstChanged = Math.min(start, slot);
  const lastChanged = Math.max(end, slot - 1);
  for (let i = firstChanged; i <= lastChanged; i++) positions[path[i]] = i;
  return true;
}

function tryOrOpt(path, positions, candidates, cost, start) {
  const first = path[start];
  const limit = Math.min(start + OR_OPT_MAX_LENGTH, path.length);
  for (let end = start; end < limit; end++) {
    const last = path[end];
    for (const neighbor of candidates[first].keys()) {
      if (tryRelocate(path, positions, cost, start, end, positions[neighbor] + 1)) return true;
    }
    for (const neighbor of candidates[last].keys()) {
      if (tryRelocate(path, positions, cost, start, end, positions[neighbor])) return true;
    }
  }
  return false;
}

export function improveSparsePath(path, candidates, budgetMs = 20_000) {
  const positions = new Int32Array(path.length);
  for (const [index, frame] of path.entries()) positions[frame] = index;
  // Free endpoints cost zero. A missing edge prevents the move, so it neither
  // adds a noncandidate edge nor compares a compact join cost to an exact cost.
  const cost = (a, b) => a === undefined || b === undefined ? 0 : candidates[a].get(b);
  const deadline = performance.now() + budgetMs;
  let improved;
  do {
    improved = false;
    for (let start = 0; start < path.length; start++) {
      if (performance.now() >= deadline) return false;
      if (tryTwoOpt(path, positions, candidates, cost, start)) improved = true;
      if (tryOrOpt(path, positions, candidates, cost, start)) improved = true;
    }
  } while (improved);
  return true;
}
