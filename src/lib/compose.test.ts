import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const composePath = fileURLToPath(new URL('../../compose.yaml', import.meta.url));

function dbPublishedPorts(): string[] {
  const lines = readFileSync(composePath, 'utf8').split('\n');
  const dbIndex = lines.findIndex((line) => line.trimEnd() === '  db:');
  const portsIndex = lines.findIndex(
    (line, index) => index > dbIndex && line.trimEnd() === '    ports:',
  );
  const ports: string[] = [];
  for (let index = portsIndex + 1; index < lines.length; index += 1) {
    const entry = lines[index].trimEnd().match(/^      - "?([^"]+)"?$/);
    if (!entry) {
      break;
    }
    const mapping = entry[1];
    if (!mapping) {
      break;
    }
    ports.push(mapping);
  }
  return ports;
}

describe('compose database port binding', () => {
  it('publishes PostgreSQL 5432 only on the loopback interface', () => {
    expect(dbPublishedPorts()).toEqual(['127.0.0.1:5432:5432']);
  });
});
