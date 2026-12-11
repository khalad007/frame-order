import { readdir } from 'node:fs/promises';

export async function listFrameNames(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && entry.name.toLowerCase().endsWith('.png'))
    .map((entry) => entry.name)
    .sort();
}
