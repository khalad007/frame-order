import { listFrameNames } from './src/frame_files.js';

const directory = process.argv[2] ?? '/frames';
let names = [];

try {
  names = await listFrameNames(directory);
  const { run } = await import('./src/solve.js');
  await run(directory, names);
} catch (error) {
  console.error(`Could not solve frame order: ${error.message}`);
  if (names.length > 0) process.stdout.write(`${names.join('\n')}\n`);
} finally {
  const seconds = process.uptime();
  const megabytes = process.resourceUsage().maxRSS / 1024;
  console.error(`Total: ${seconds.toFixed(1)} s, peak RSS: ${megabytes.toFixed(0)} MB`);
}
