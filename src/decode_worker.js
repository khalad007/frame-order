import { parentPort, workerData } from 'node:worker_threads';
import { decodeFrame } from './load.js';

const { directory, share, mode, mixRgbScale, includeCompact } = workerData;
for (const { index, name } of share) {
  const result = await decodeFrame(directory, name, mode, mixRgbScale, includeCompact);
  const transfer = result.features ? [result.features.buffer] : [];
  if (result.compact) transfer.push(result.compact.buffer);
  parentPort.postMessage({ index, ...result }, transfer);
}
