import { run } from './src/solve.js';

try {
  await run(process.argv[2] ?? '/frames');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
