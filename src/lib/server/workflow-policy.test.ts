import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface WorkflowFile {
  name: string;
  lines: string[];
  text: string;
}

interface JobBlock {
  name: string;
  lines: string[];
}

const workflowsDirectory = fileURLToPath(new URL('../../../.github/workflows', import.meta.url));

function readWorkflows(): WorkflowFile[] {
  return readdirSync(workflowsDirectory)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort()
    .map((name) => {
      const text = readFileSync(join(workflowsDirectory, name), 'utf8');
      return { name, lines: text.split(/\r?\n/), text };
    });
}

function topLevelBlock(lines: string[], key: string): string[] {
  const index = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (index === -1) {
    return [];
  }
  const inlineValue = lines[index].slice(key.length + 1).trim();
  const block = inlineValue ? [inlineValue] : [];
  for (let lineIndex = index + 1; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (line.trim() === '') {
      continue;
    }
    if (!/^\s/.test(line)) {
      break;
    }
    block.push(line);
  }
  return block;
}

function jobBlocks(lines: string[]): JobBlock[] {
  const blocks: JobBlock[] = [];
  let current: JobBlock | undefined;
  for (const line of topLevelBlock(lines, 'jobs')) {
    const match = /^  ([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (match) {
      current = { name: match[1], lines: [] };
      blocks.push(current);
      continue;
    }
    if (current) {
      current.lines.push(line);
    }
  }
  return blocks;
}

function stepBlocks(lines: string[]): string[][] {
  const blocks: string[][] = [];
  let current: string[] | undefined;
  let currentIndent = -1;
  for (const line of lines) {
    const stepMatch = /^(\s*)-\s+/.exec(line);
    if (stepMatch) {
      const indent = stepMatch[1].length;
      if (current && indent > currentIndent) {
        current.push(line);
        continue;
      }
      current = [line];
      currentIndent = indent;
      blocks.push(current);
      continue;
    }
    if (!current || line.trim() === '') {
      continue;
    }
    const indent = line.length - line.trimStart().length;
    if (indent <= currentIndent) {
      current = undefined;
      currentIndent = -1;
      continue;
    }
    current.push(line);
  }
  return blocks;
}

const workflows = readWorkflows();

describe('GitHub Actions workflow policy', () => {
  it('has at least one workflow to inspect', () => {
    expect(workflows.length).toBeGreaterThan(0);
  });

  it.each(workflows)(
    '$name pins every action to a full commit SHA with a version comment',
    ({ lines }) => {
      const violations: string[] = [];

      for (const line of lines) {
        const match = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/.exec(line);
        if (!match) {
          continue;
        }
        const reference = match[1];
        const trailing = match[2];
        if (reference.startsWith('./')) {
          continue;
        }
        if (!/^[^@\s]+@[0-9a-f]{40}$/.test(reference)) {
          violations.push(line.trim());
          continue;
        }
        if (!/#\s*\S+/.test(trailing)) {
          violations.push(line.trim());
        }
      }

      expect(violations).toEqual([]);
    },
  );

  it.each(workflows)('$name grants only contents: read at the top level', ({ lines }) => {
    const permissions = topLevelBlock(lines, 'permissions').join('\n');

    expect(permissions).toMatch(/contents:\s*read/);
    expect(permissions).not.toMatch(/[A-Za-z-]+:\s*write/);
  });

  it.each(workflows)('$name sets timeout-minutes on every job', ({ lines }) => {
    const jobs = jobBlocks(lines);
    expect(jobs.length).toBeGreaterThan(0);

    const missingTimeouts = jobs
      .filter(
        (job) =>
          !job.lines.some((line) => /^ {4}timeout-minutes:\s*\d+\s*(?:#.*)?$/.test(line)),
      )
      .map((job) => job.name);

    expect(missingTimeouts).toEqual([]);
  });

  it.each(workflows)(
    '$name keys concurrency by workflow and ref and cancels superseded pull-request runs',
    ({ lines }) => {
      const concurrency = topLevelBlock(lines, 'concurrency').join('\n');

      expect(concurrency).toMatch(
        /\$\{\{\s*github\.workflow\s*\}\}\s*-\s*\$\{\{\s*github\.ref\s*\}\}/,
      );

      const cancelExpression = /cancel-in-progress:\s*(.*)/.exec(concurrency)?.[1]?.trim() ?? '';
      expect(cancelExpression).not.toBe('');
      expect(cancelExpression).not.toBe('true');
      expect(cancelExpression).toMatch(/pull_request|github\.ref\s*!=\s*'refs\/heads\/main'/);
    },
  );

  it.each(workflows)('$name disables persisted checkout credentials', ({ lines }) => {
    const missingPersistence = stepBlocks(lines)
      .filter((block) => block.some((line) => /^\s*(?:-\s+)?uses:\s+actions\/checkout@/.test(line)))
      .filter((block) => !block.some((line) => /persist-credentials:\s*false\b/.test(line)))
      .map((block) => block[0].trim());

    expect(missingPersistence).toEqual([]);
  });

  it.each(workflows)('$name does not use pull_request_target', ({ text }) => {
    expect(text).not.toMatch(/^\s*pull_request_target\s*:/m);
  });

  it.each(workflows)(
    '$name does not expose secrets to pull-request workflows',
    ({ lines, text }) => {
      const pullsPullRequests = /\bpull_request\b/.test(topLevelBlock(lines, 'on').join('\n'));

      if (pullsPullRequests) {
        expect(text).not.toMatch(/\bsecrets\./);
      }
    },
  );
});
