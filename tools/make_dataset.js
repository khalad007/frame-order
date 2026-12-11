// Usage: node tools/make_dataset.js <truthDir> <outDir>
// Writes the ordered filenames to <outDir>.truth.json beside the dataset.

import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => !arg)) {
    throw new Error('Usage: node tools/make_dataset.js <truthDir> <outDir>');
  }

  const [truthDir, outputPath] = args;
  const outDir = resolve(outputPath);
  const entries = await readdir(truthDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && extname(entry.name).toLowerCase() === '.png')
    .map((entry) => entry.name)
    .sort();

  await mkdir(outDir, { recursive: true });
  if ((await readdir(outDir)).length > 0) {
    throw new Error(`Output directory is not empty: ${outDir}`);
  }

  const truth = [];
  for (const file of files) {
    while (true) {
      const name = `${randomBytes(4).toString('hex')}.png`;
      try {
        await copyFile(join(truthDir, file), join(outDir, name), constants.COPYFILE_EXCL);
      } catch (error) {
        if (error.code === 'EEXIST') continue;
        throw error;
      }
      truth.push(name);
      break;
    }
  }

  await writeFile(`${outDir}.truth.json`, `${JSON.stringify(truth, null, 2)}\n`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
