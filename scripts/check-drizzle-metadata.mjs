import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = process.cwd();
const journalPath = join(root, 'drizzle', 'meta', '_journal.json');
const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
const latestEntry = journal.entries.at(-1);
if (!latestEntry || typeof latestEntry.idx !== 'number') {
  throw new Error(`Drizzle journal has no latest entry: ${journalPath}`);
}
const committedPath = join(
  root,
  'drizzle',
  'meta',
  `${String(latestEntry.idx).padStart(4, '0')}_snapshot.json`,
);
const workspace = mkdtempSync(join(tmpdir(), 'freeflow-drizzle-check-'));
const outputDirectory = join(workspace, 'drizzle');
const configPath = join(workspace, 'drizzle.check.config.ts');

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

function withoutGeneratedIds(snapshot) {
  const clone = structuredClone(snapshot);
  delete clone.id;
  delete clone.prevId;
  return stableStringify(clone);
}

try {
  writeFileSync(
    configPath,
    `export default ${JSON.stringify({
      dialect: 'postgresql',
      schema: join(root, 'src', 'lib', 'server', 'db', 'schema.ts'),
      out: outputDirectory,
    })};\n`,
  );
  execFileSync(
    process.execPath,
    [join(root, 'node_modules', 'drizzle-kit', 'bin.cjs'), 'generate', '--config', configPath],
    { cwd: root, stdio: 'inherit' },
  );

  const generatedPath = join(outputDirectory, 'meta', '0000_snapshot.json');
  if (!existsSync(generatedPath)) {
    throw new Error(`drizzle-kit did not generate ${generatedPath}`);
  }

  const committed = withoutGeneratedIds(JSON.parse(readFileSync(committedPath, 'utf8')));
  const generated = withoutGeneratedIds(JSON.parse(readFileSync(generatedPath, 'utf8')));
  if (committed !== generated) {
    console.error(
      `Drizzle metadata drift detected between ${committedPath} and the schema.`,
    );
    process.exitCode = 1;
  }
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
