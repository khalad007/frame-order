import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { PNG } from 'pngjs';
import { getDistanceMode } from './distance.js';

const featureModes = ['rgb32', 'gray64', 'grad32', 'mix', 'norm32'];
const size = 32;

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

export function decodePng(bytes) {
  return PNG.sync.read(withoutTransparencyKey(bytes), { skipRescale: true });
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

async function loadFrame(directory, name, mode, mixRgbScale) {
  const bytes = await readFile(join(directory, name));
  const png = decodePng(bytes);
  return {
    name,
    features: extractFeatures(png, mode, mixRgbScale),
    digest: createHash('sha256').update(bytes).digest('hex'),
  };
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export async function loadFrames(directory) {
  const mode = process.env.FEATURE_MODE ?? 'rgb32';
  if (!featureModes.includes(mode)) {
    throw new Error(`Unknown FEATURE_MODE ${JSON.stringify(mode)}. Expected ${featureModes.join(', ')}.`);
  }
  const mixRgbScale = mode === 'mix' && getDistanceMode() === 'l2' ? 1 / Math.sqrt(3) : 1 / 3;
  const entries = await readdir(directory, { withFileTypes: true });
  const frames = [];
  const failed = [];
  for (const entry of entries) {
    const { name } = entry;
    if (!(entry.isFile() || entry.isSymbolicLink()) || !name.toLowerCase().endsWith('.png')) continue;
    try {
      frames.push(await loadFrame(directory, name, mode, mixRgbScale));
    } catch (error) {
      console.error(`Could not decode ${JSON.stringify(name)}: ${error.message}`);
      failed.push(name);
    }
  }
  // Use content to break distance ties. Identical files are interchangeable.
  frames.sort((a, b) => compare(a.digest, b.digest) || compare(a.name, b.name));
  return { frames, failed: failed.sort() };
}
