// Usage: node tools/cues.js <truth.json> <framesDir>
// Segment ranges are zero-based and inclusive. Skewness is the standardized third moment.

import { readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { decodePng, rgbSampleScale } from '../src/load.js';
import { loadTruthFrames, splitTruth } from './truth_segments.js';

function frameCues(png) {
  const { width, height, data } = png;
  const luma = new Uint32Array(width * height);
  let total = 0;
  for (let i = 0; i < luma.length; i++) {
    const offset = i * 4;
    const value = 299 * data[offset] + 587 * data[offset + 1] + 114 * data[offset + 2];
    luma[i] = value;
    total += value;
  }

  let laplacian = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      laplacian += Math.abs(luma[i - 1] + luma[i + 1] + luma[i - width] + luma[i + width] - 4 * luma[i]);
    }
  }
  const scale = rgbSampleScale(png) / 1000;
  return {
    brightness: total * scale / luma.length,
    sharpness: width < 3 || height < 3 ? 0 : laplacian * scale / ((width - 2) * (height - 2)),
  };
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function skewness(values) {
  const center = mean(values);
  let second = 0;
  let third = 0;
  for (const value of values) {
    const deviation = value - center;
    second += deviation ** 2;
    third += deviation ** 3;
  }
  return second === 0 ? null : (third / values.length) / (second / values.length) ** 1.5;
}

function printVotes(label, votes) {
  console.log(`${label} votes: forward ${votes.forward}, backward ${votes.backward}, no vote ${votes['no vote']}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/cues.js <truth.json> <framesDir>');
  }
  const [, framesDir] = args;
  const dataset = basename(resolve(framesDir));
  console.error(`Loading solver features for ${dataset}`);
  const { frames, truthOrder } = await loadTruthFrames(...args);
  const segments = splitTruth(frames, truthOrder);
  const brightnessVotes = { forward: 0, backward: 0, 'no vote': 0 };
  const sharpnessVotes = { forward: 0, backward: 0, 'no vote': 0 };
  console.log('Dataset\tTrue indices\tLength\tBrightness difference\tBrightness vote\tSharpness skewness\tSharpness vote');
  let start = 0;
  for (const segment of segments) {
    const firstIndex = start;
    start += segment.length;
    if (segment.length < 20) continue;
    console.error(`Measuring ${dataset} frames ${firstIndex} to ${start - 1}`);
    const brightness = [];
    const sharpness = [];
    for (const [index, frame] of segment.entries()) {
      const { name } = frames[frame];
      const bytes = await readFile(join(framesDir, name));
      const cues = frameCues(decodePng(bytes));
      brightness.push(cues.brightness);
      sharpness.push(cues.sharpness);
      if ((index + 1) % 100 === 0) console.error(`Measured ${index + 1}/${segment.length} frames in segment`);
    }

    const window = Math.floor(segment.length * 0.1);
    const difference = mean(brightness.slice(0, window)) - mean(brightness.slice(-window));
    const brightnessVote = difference < -3 ? 'forward' : difference > 3 ? 'backward' : 'no vote';
    const changes = sharpness.slice(1).map((value, index) => value - sharpness[index]);
    const skew = skewness(changes);
    const sharpnessVote = skew > 0.3 ? 'forward' : skew < -0.3 ? 'backward' : 'no vote';
    brightnessVotes[brightnessVote]++;
    sharpnessVotes[sharpnessVote]++;
    console.log([dataset, `${firstIndex} to ${start - 1}`, segment.length, difference,
      brightnessVote, skew ?? 'N/A', sharpnessVote].join('\t'));
  }
  printVotes('Brightness', brightnessVotes);
  printVotes('Sharpness', sharpnessVotes);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
