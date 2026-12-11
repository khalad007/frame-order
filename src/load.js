import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { PNG } from 'pngjs';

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

function cellRanges(length) {
  return Array.from({ length: size }, (_, cell) => {
    const start = Math.ceil(cell * length / size);
    const end = Math.ceil((cell + 1) * length / size);
    if (start < end) return [start, end];
    // When the source is smaller than the grid, sample empty boxes at their centers.
    const nearest = Math.floor((cell + 0.5) * length / size);
    return [nearest, nearest + 1];
  });
}

function extractFeatures({ width, height, data, depth, colorType }) {
  const features = new Float32Array(size * size * 3);
  const columns = cellRanges(width);
  const rows = cellRanges(height);
  const scale = colorType === 3 ? 1 : 255 / (2 ** depth - 1);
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

async function loadFrame(directory, name) {
  const bytes = await readFile(join(directory, name));
  const png = PNG.sync.read(withoutTransparencyKey(bytes), { skipRescale: true });
  return {
    name,
    features: extractFeatures(png),
    digest: createHash('sha256').update(bytes).digest('hex'),
  };
}

function compare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export async function loadFrames(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const frames = [];
  const failed = [];
  for (const entry of entries) {
    const { name } = entry;
    if (!(entry.isFile() || entry.isSymbolicLink()) || !name.toLowerCase().endsWith('.png')) continue;
    try {
      frames.push(await loadFrame(directory, name));
    } catch (error) {
      console.error(`Could not decode ${JSON.stringify(name)}: ${error.message}`);
      failed.push(name);
    }
  }
  // Use content to break distance ties. Identical files are interchangeable.
  frames.sort((a, b) => compare(a.digest, b.digest) || compare(a.name, b.name));
  return { frames, failed: failed.sort() };
}
