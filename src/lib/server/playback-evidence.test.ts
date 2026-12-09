import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PLAYBACK_EVIDENCE_DOCUMENT = 'docs/catalog-ux/playback-evidence.md';

function repositoryPath(relativePath: string): string {
  return fileURLToPath(new URL(relativePath, import.meta.url));
}

function readPlaybackEvidence(): string {
  const path = repositoryPath(`../../../${PLAYBACK_EVIDENCE_DOCUMENT}`);
  expect(existsSync(path), `${PLAYBACK_EVIDENCE_DOCUMENT} should exist`).toBe(true);
  return readFileSync(path, 'utf8');
}

function matrixHeaderRow(evidence: string): string {
  return (
    evidence
      .split('\n')
      .find((line) => /\|\s*Routine\s*\|/.test(line) && /\|\s*Browser\s*\|/.test(line)) ?? ''
  );
}

describe('playback reproduction evidence', () => {
  it('exists as a non-empty markdown record', () => {
    expect(readPlaybackEvidence().trim()).not.toBe('');
  });

  it('records the routine and browser matrix', () => {
    const evidence = readPlaybackEvidence();

    expect(matrixHeaderRow(evidence)).not.toBe('');
    expect(evidence).toContain('Chromium');
    expect(evidence).toContain('Firefox');
    expect(evidence).toContain('WebKit');
  });

  it('records the click-to-play, timeout and root-cause observations', () => {
    const evidence = readPlaybackEvidence();

    expect(evidence).toContain('youtube.com');
    expect(evidence).toContain('autoplay=1');
    expect(evidence).toMatch(/no iframe|no player|no embedded player/i);
    expect(evidence).toMatch(/five[- ]second|5[- ]second|fixed[- ]timeout/i);
    expect(evidence).toMatch(/observation/i);
    expect(evidence).toMatch(/not (a )?root[- ]cause/i);
    expect(evidence).toMatch(/definite app-side defects?/i);
  });

  it('references the existing player tests and ticket 03', () => {
    const evidence = readPlaybackEvidence();

    expect(evidence).toContain('shows a bounded playback error when the player does not load');
    expect(evidence).toContain(
      'shows a bounded error when the player reports ready but never starts playing',
    );
    expect(evidence).toContain('tests/e2e/routine-playback.spec.ts');
    expect(evidence).toContain('#80');
  });

  it('records the exact playback error and retry control', () => {
    const evidence = readPlaybackEvidence();

    expect(evidence).toContain('The video player could not start.');
    expect(evidence).toContain('Retry playback');
  });

  it('records both real staging routines, channels and source IDs', () => {
    const evidence = readPlaybackEvidence();

    expect(evidence).toContain('10 min Morning Power Yoga Flow - Intermediate Morning Yoga');
    expect(evidence).toContain('Yoga With Kassandra');
    expect(evidence).toContain('Yoga For the Winter Blues - Yoga for Depression');
    expect(evidence).toContain('Yoga With Adriene');
    expect(evidence).toContain('qUsVn9LRNOU');
    expect(evidence).toContain('7z6nRakUcWs');
  });

  it('records the run date, browser versions and whether the symptom reproduced', () => {
    const evidence = readPlaybackEvidence();

    expect(evidence).toMatch(/2026-12-09/);
    expect(evidence).toContain('131.0.6778.33');
    expect(evidence).toContain('132.0');
    expect(evidence).toContain('18.2');
    expect(evidence).toMatch(/symptom reproduced/i);
  });
});
