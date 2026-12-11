import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { crc32 } from 'node:zlib';
import { PNG } from 'pngjs';
import { getDistanceMode } from './distance.js';
import { listFrameNames } from './frame_files.js';
import { selectDecodeWorkers } from './decode_parallelism.js';

const featureModes = ['rgb32', 'gray64', 'grad32', 'mix', 'norm32'];
const size = 32;
export const DENSE_FRAME_LIMIT = 6000;

// pngjs clears RGB for grayscale and truecolor transparency keys.
// Omit that metadata so transparent pixels keep their source colors.
function withoutTransparencyKey(bytes) {
  const colorType = bytes[25];
  if (colorType !== 0 && colorType !== 2) return bytes;

  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + length + 12;
    if (end > bytes.length) break;
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (type === 'tRNS') {
      if (crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) {
        throw new Error('Invalid tRNS checksum');
      }
      return Buffer.concat([bytes.subarray(0, offset), bytes.subarray(end)]);
    }
    if (type === 'IDAT' || type === 'IEND') break;
    offset = end;
  }
  return bytes;
}

export function decodePng(bytes, { skipRescale = true } = {}) {
  const png = PNG.sync.read(withoutTransparencyKey(bytes), { skipRescale });
  if (png.width === 0 || png.height === 0) throw new Error('PNG dimensions must be positive');
  if (!skipRescale) png.depth = 8;
  return png;
}

export function rgbSampleScale({ depth, colorType }) {
  return colorType === 3 ? 1 : 255 / (2 ** depth - 1);
}

function cellRanges(length, size) {
  return Array.from({ length: size }, (_, cell) => {
    const start = Math.ceil(cell * length / size);
    const end = Math.ceil((cell + 1) * length / size);
    if (start < end) return [start, end];
    // When the source is smaller than the grid, sample empty boxes at their centers.
    const nearest = Math.floor((cell + 0.5) * length / size);
    return [nearest, nearest + 1];
  });
}

function boxRgb(png, size) {
  const { width, height, data } = png;
  const features = new Float32Array(size * size * 3);
  const columns = cellRanges(width, size);
  const rows = cellRanges(height, size);
  const scale = rgbSampleScale(png);
  let index = 0;
  for (const [top, bottom] of rows) {
    for (const [left, right] of columns) {
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let y = top; y < bottom; y++) {
        let pixel = (y * width + left) * 4;
        const end = (y * width + right) * 4;
        for (; pixel < end; pixel += 4) {
          red += data[pixel];
          green += data[pixel + 1];
          blue += data[pixel + 2];
        }
      }
      const factor = scale / ((bottom - top) * (right - left));
      features[index++] = red * factor;
      features[index++] = green * factor;
      features[index++] = blue * factor;
    }
  }
  return features;
}

function grayscale(rgb) {
  const gray = new Float32Array(rgb.length / 3);
  for (let i = 0; i < gray.length; i++) {
    const index = i * 3;
    gray[i] = (299 * rgb[index] + 587 * rgb[index + 1] + 114 * rgb[index + 2]) / 1000;
  }
  return gray;
}

function sobel(gray) {
  const gradients = new Float32Array(gray.length);
  for (let y = 0; y < size; y++) {
    const top = Math.max(0, y - 1) * size;
    const middle = y * size;
    const bottom = Math.min(size - 1, y + 1) * size;
    for (let x = 0; x < size; x++) {
      const left = Math.max(0, x - 1);
      const right = Math.min(size - 1, x + 1);
      const horizontal = gray[top + right] - gray[top + left]
        + 2 * (gray[middle + right] - gray[middle + left])
        + gray[bottom + right] - gray[bottom + left];
      const vertical = gray[bottom + left] - gray[top + left]
        + 2 * (gray[bottom + x] - gray[top + x])
        + gray[bottom + right] - gray[top + right];
      gradients[middle + x] = Math.sqrt(horizontal ** 2 + vertical ** 2);
    }
  }
  return gradients;
}

function extractFeatures(png, mode, mixRgbScale) {
  if (mode === 'gray64') return grayscale(boxRgb(png, 64));

  const rgb = boxRgb(png, size);
  if (mode === 'rgb32') return rgb;

  const gray = grayscale(rgb);
  if (mode === 'norm32') {
    const mean = gray.reduce((sum, value) => sum + value, 0) / gray.length;
    for (let i = 0; i < rgb.length; i++) rgb[i] -= mean;
    return rgb;
  }

  const gradients = sobel(gray);
  if (mode === 'grad32') return gradients;

  // A Sobel magnitude is at most sqrt(20) times the grayscale range.
  // Match the two blocks' maximum contributions under the chosen metric.
  const mixed = new Float32Array(rgb.length + gradients.length);
  const gradientScale = 1 / Math.sqrt(20);
  for (let i = 0; i < rgb.length; i++) mixed[i] = rgb[i] * mixRgbScale;
  for (let i = 0; i < gradients.length; i++) mixed[rgb.length + i] = gradients[i] * gradientScale;
  return mixed;
}

export async function decodeFrame(directory, name, mode, mixRgbScale, includeCompact) {
  let bytes;
  let png;
  try {
    bytes = await readFile(join(directory, name));
    // Keep the existing sample arithmetic below 16 bits. Rescale 16-bit RGB
    // samples to 8 bits before averaging.
    png = decodePng(bytes, { skipRescale: bytes[24] !== 16 });
  } catch (error) {
    return { error: error.message };
  }
  return {
    features: extractFeatures(png, mode, mixRgbScale),
    ...(includeCompact ? { compact: boxRgb(png, 6) } : {}),
    digest: createHash('sha256').update(bytes).digest('hex'),
  };
}

async function decodeInWorkers(directory, names, mode, mixRgbScale, count, includeCompact) {
  const results = new Array(names.length);
  const workers = [];
  const shares = Array.from({ length: count }, () => []);
  for (const [index, name] of names.entries()) shares[index % count].push({ index, name });

  try {
    await Promise.all(shares.map(async (share) => {
      const worker = new Worker(new URL('./decode_worker.js', import.meta.url), {
        workerData: { directory, share, mode, mixRgbScale, includeCompact },
      });
      workers.push(worker);
      await new Promise((resolve, reject) => {
        let received = 0;
        worker.on('message', ({ index, ...result }) => {
          results[index] = result;
          received++;
        });
        worker.on('error', reject);
        worker.once('exit', (code) => {
          if (code !== 0) reject(new Error(`Decode worker exited with code ${code}`));
          else if (received !== share.length) reject(new Error('Decode worker returned incomplete results'));
          else resolve();
        });
      });
    }));
    return results;
  } catch (error) {
    await Promise.allSettled(workers.map((worker) => worker.terminate()));
    throw error;
  }
}

export async function loadFrames(directory, names) {
  const mode = process.env.FEATURE_MODE ?? 'rgb32';
  if (!featureModes.includes(mode)) {
    throw new Error(`Unknown FEATURE_MODE ${JSON.stringify(mode)}. Expected ${featureModes.join(', ')}.`);
  }
  const mixRgbScale = mode === 'mix' && getDistanceMode() === 'l2' ? 1 / Math.sqrt(3) : 1 / 3;
  names ??= await listFrameNames(directory);
  const includeCompact = names.length > DENSE_FRAME_LIMIT;
  const { count, source } = names.length
    ? await selectDecodeWorkers()
    : { count: 0, source: 'no frames' };
  console.error(`Decode workers: ${count} (${source})`);
  let results;
  if (count > 1) {
    try {
      results = await decodeInWorkers(directory, names, mode, mixRgbScale, count, includeCompact);
    } catch (error) {
      console.error(`Decode workers failed: ${error.message}. Falling back to single-threaded decoding.`);
      console.error('Decode workers: 1 (worker failure fallback)');
    }
  }
  if (!results) {
    results = [];
    for (const name of names) results.push(await decodeFrame(directory, name, mode, mixRgbScale, includeCompact));
  }

  const frames = [];
  const failed = [];
  for (const [index, result] of results.entries()) {
    const name = names[index];
    if ('error' in result) {
      console.error(`Could not decode ${JSON.stringify(name)}: ${result.error}`);
      failed.push(name);
    } else {
      frames.push({ name, ...result });
    }
  }
  // Preserve the solver's content-based indices. Stable sorting keeps the
  // sorted filename order within identical files.
  frames.sort((a, b) => a.digest < b.digest ? -1 : a.digest > b.digest ? 1 : 0);
  return { frames, failed };
}
