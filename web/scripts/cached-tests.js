// Use esbuild for dependency discovery only. Node runs the original, isolated test files.
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { finished } from 'node:stream/promises';
import { build } from 'esbuild';

const cache = 'node_modules/.cache/tests';
const portable = (file) => file.replaceAll('\\', '/');
const tests = globSync('src/**/*.test.js').map(portable).sort();
const fixtures = {
  'src/features/corpus/columnarCorpus.test.js': ['../data/corpus/catalog.parquet'],
};

async function fingerprints() {
  const { metafile } = await build({
    entryPoints: tests,
    outdir: cache,
    bundle: true,
    platform: 'node',
    packages: 'external',
    format: 'esm',
    loader: { '.json': 'file' },
    metafile: true,
    write: false,
  });
  const digests = new Map();
  function digest(file) {
    if (!digests.has(file)) {
      digests.set(file, createHash('sha256').update(readFileSync(file)).digest('hex'));
    }
    return digests.get(file);
  }

  const common = [
    process.version,
    process.platform,
    process.arch,
    process.env.NODE_OPTIONS,
    digest('package-lock.json'),
    digest('package.json'),
    digest('scripts/cached-tests.js'),
  ];
  return new Map(
    tests.map((test) => {
      const files = new Set([test]);
      for (const file of files) {
        for (const dependency of metafile.inputs[file].imports) {
          if (!dependency.external) files.add(dependency.path);
        }
      }
      const inputs = [...files, ...(fixtures[test] ?? [])]
        .sort()
        .map((file) => [file, digest(file)]);
      // The city test checks tile presence, not the contents of the images.
      if (test === 'src/features/planner/city.test.js') {
        inputs.push(
          readdirSync('src/features/planner/atlas/city')
            .filter((name) => name.endsWith('.webp'))
            .sort(),
        );
      }
      const key = createHash('sha256')
        .update(JSON.stringify([common, inputs]))
        .digest('hex');
      return [test, cache + '/' + key];
    }),
  );
}

const before = await fingerprints();
const pending = tests.filter((test) => !existsSync(before.get(test)));
console.log(`Web tests: ${tests.length - pending.length} cached, ${pending.length} to run`);
if (pending.length) {
  const passed = new Set();
  const results = run({ files: pending, concurrency: true });
  results.on('test:summary', ({ file, success, counts }) => {
    if (!success) process.exitCode = 1;
    if (file && success && !counts.skipped && !counts.todo) {
      passed.add(portable(relative(process.cwd(), file)));
    }
  });
  const reporter = results.compose(spec);
  reporter.pipe(process.stdout);
  await finished(reporter, { cleanup: true });
  const after = await fingerprints();
  mkdirSync(cache, { recursive: true });
  for (const test of passed) {
    if (before.get(test) === after.get(test)) writeFileSync(before.get(test), '');
  }
}
