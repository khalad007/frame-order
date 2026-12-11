export function findRoot(parents, vertex) {
  while (vertex !== parents[vertex]) {
    parents[vertex] = parents[parents[vertex]];
    vertex = parents[vertex];
  }
  return vertex;
}
