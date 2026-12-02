import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type CriterionStatus = "pass" | "fail" | "blocked";
export type Manifest = string[];

export type CriterionResult = {
  id: string;
  status: CriterionStatus;
  evidence: string;
  expected: string | null;
  actual: string | null;
  reproduction: string[];
};

export type QaReport = {
  verdict: CriterionStatus;
  criteria: CriterionResult[];
};

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] };

const STATUSES: CriterionStatus[] = ["pass", "fail", "blocked"];
const TOP_KEYS = ["verdict", "criteria"];
const CRITERION_KEYS = ["id", "status", "evidence", "expected", "actual", "reproduction"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isStatus(value: unknown): value is CriterionStatus {
  return typeof value === "string" && (STATUSES as string[]).includes(value);
}

export function verdictFor(statuses: CriterionStatus[]): CriterionStatus {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("blocked")) return "blocked";
  return "pass";
}

export function validateManifest(value: unknown): ValidationResult<Manifest> {
  if (!Array.isArray(value)) return { ok: false, errors: ["manifest: expected an array"] };
  if (value.length === 0) {
    return { ok: false, errors: ["manifest: expected at least one criterion id"] };
  }

  const errors: string[] = [];
  const seen = new Map<string, number>();
  const ids: string[] = [];

  value.forEach((entry, index) => {
    const path = `manifest[${index}]`;
    if (!isNonEmptyString(entry)) {
      errors.push(`${path}: expected a non-empty string`);
      return;
    }

    const id = entry.trim();
    const first = seen.get(id);
    if (first !== undefined) {
      errors.push(`${path}: duplicate id "${id}" (already used by manifest[${first}])`);
      return;
    }

    seen.set(id, index);
    ids.push(id);
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: ids };
}

function checkKeys(
  value: Record<string, unknown>,
  keys: string[],
  path: string,
  errors: string[],
): void {
  for (const key of keys) {
    if (!(key in value)) errors.push(`${path}${key}: missing required key`);
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) errors.push(`${path}${key}: unexpected key`);
  }
}

function checkExpectedActual(
  value: unknown,
  path: string,
  status: CriterionStatus | null,
  errors: string[],
): void {
  if (!(value === null || isNonEmptyString(value))) {
    errors.push(`${path}: expected a non-empty string or null`);
    return;
  }

  if (status === "fail" && !isNonEmptyString(value)) {
    errors.push(`${path}: fail status needs a non-empty value`);
  }
}

export function validateReport(value: unknown, manifest: Manifest): ValidationResult<QaReport> {
  if (!isRecord(value)) return { ok: false, errors: ["report: expected an object"] };

  const manifestResult = validateManifest(manifest);
  if (!manifestResult.ok) return manifestResult;
  const manifestIds = new Set(manifestResult.value);

  const errors: string[] = [];
  checkKeys(value, TOP_KEYS, "", errors);

  if (!isStatus(value.verdict)) {
    errors.push('verdict: expected "pass", "fail" or "blocked"');
  }

  if (!Array.isArray(value.criteria)) {
    errors.push("criteria: expected an array");
    return { ok: false, errors };
  }
  const seen = new Map<string, number>();
  const byId = new Map<string, CriterionResult>();
  const statuses: CriterionStatus[] = [];

  value.criteria.forEach((entry, index) => {
    const path = `criteria[${index}]`;
    if (!isRecord(entry)) {
      errors.push(`${path}: expected an object`);
      return;
    }

    checkKeys(entry, CRITERION_KEYS, `${path}.`, errors);

    let id: string | null = null;
    if (!isNonEmptyString(entry.id)) {
      errors.push(`${path}.id: expected a non-empty string`);
    } else {
      id = entry.id.trim();
      const first = seen.get(id);
      if (first !== undefined) {
        errors.push(`${path}.id: duplicate id "${id}" (already used by criteria[${first}])`);
      } else {
        seen.set(id, index);
        if (!manifestIds.has(id)) {
          errors.push(`${path}.id: unexpected id "${id}" (not in manifest)`);
        }
      }
    }

    const status = isStatus(entry.status) ? entry.status : null;
    if (status === null) {
      errors.push(`${path}.status: expected "pass", "fail" or "blocked"`);
    } else {
      statuses.push(status);
    }

    if (!isNonEmptyString(entry.evidence)) {
      errors.push(`${path}.evidence: expected a non-empty string`);
    }

    checkExpectedActual(entry.expected, `${path}.expected`, status, errors);
    checkExpectedActual(entry.actual, `${path}.actual`, status, errors);

    let reproduction: string[] = [];
    if (!Array.isArray(entry.reproduction)) {
      errors.push(`${path}.reproduction: expected an array`);
    } else {
      let reproductionValid = true;
      entry.reproduction.forEach((step, stepIndex) => {
        if (!isNonEmptyString(step)) {
          errors.push(`${path}.reproduction[${stepIndex}]: expected a non-empty string`);
          reproductionValid = false;
        }
      });
      if (status === "fail" && entry.reproduction.length === 0) {
        errors.push(`${path}.reproduction: fail status needs at least one step`);
      }
      if (reproductionValid) reproduction = entry.reproduction.map((step) => step.trim());
    }

    if (id !== null && status !== null && !byId.has(id)) {
      byId.set(id, {
        id,
        status,
        evidence: isNonEmptyString(entry.evidence) ? entry.evidence : "",
        expected: typeof entry.expected === "string" ? entry.expected : null,
        actual: typeof entry.actual === "string" ? entry.actual : null,
        reproduction,
      });
    }
  });

  for (const id of manifestResult.value) {
    if (!seen.has(id)) errors.push(`criteria: missing id "${id}"`);
  }

  const statusesValid = statuses.length === value.criteria.length;
  const verdictValid = isStatus(value.verdict);
  if (statusesValid && verdictValid) {
    const expectedVerdict = verdictFor(statuses);
    if (value.verdict !== expectedVerdict) {
      errors.push(
        `verdict: expected "${expectedVerdict}" from criterion statuses, got "${value.verdict}"`,
      );
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      verdict: value.verdict as CriterionStatus,
      criteria: manifestResult.value.map((id) => byId.get(id) as CriterionResult),
    },
  };
}

const JSON_FENCE = /```([^\n`]*)\n([\s\S]*?)```/g;

export function extractReport(text: string, manifest: Manifest): ValidationResult<QaReport> {
  const fence = new RegExp(JSON_FENCE.source, "g");
  let block: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(text)) !== null) {
    if (match[1].trim().toLowerCase() === "json") block = match[2];
  }

  if (block !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block);
    } catch (error) {
      return { ok: false, errors: [`invalid JSON: ${(error as Error).message}`] };
    }
    return validateReport(parsed, manifest);
  }

  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, errors: ["no json block found"] };
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return { ok: false, errors: ["no json block found"] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return { ok: false, errors: [`invalid JSON: ${(error as Error).message}`] };
  }
  return validateReport(parsed, manifest);
}

export function repairPrompt(errors: string[]): string {
  return (
    "Your acceptance QA report is invalid. Fix these errors and reply with only the corrected object in one ```json block, following the acceptance-qa report contract:\n" +
    errors.map((error) => "- " + error).join("\n")
  );
}

const USAGE = [
  "Usage:",
  "  qa.ts extract <manifest-path> <response-file>",
  "  qa.ts validate <manifest-path> <report-json>",
  "  qa.ts gate <manifest-path> <report-json>",
  "",
  "Use - for the response or report argument to read stdin.",
].join("\n");

function readInput(target: string): string {
  return target === "-" ? readFileSync(0, "utf8") : readFileSync(target, "utf8");
}

function fail(errors: string[], code: number): number {
  process.stderr.write(errors.map((error) => error + "\n").join(""));
  return code;
}

function parseJson(text: string, label = ""): ValidationResult<unknown> {
  try {
    const payload = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    return { ok: true, value: JSON.parse(payload) };
  } catch (error) {
    const prefix = label === "" ? "" : `${label}: `;
    return { ok: false, errors: [`${prefix}invalid JSON: ${(error as Error).message}`] };
  }
}

function loadManifest(target: string): ValidationResult<Manifest> {
  const parsed = parseJson(readInput(target), "manifest");
  if (!parsed.ok) return parsed;
  return validateManifest(parsed.value);
}

function loadReportArgument(target: string): ValidationResult<unknown> {
  if (target === "-") return parseJson(readInput(target));

  if (!existsSync(target)) {
    const trimmed = target.trimStart();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) return parseJson(target);
  }

  const text = readInput(target);
  return parseJson(text);
}

function emit(value: QaReport): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

export function main(argv: string[]): number {
  const [command, manifestTarget, reportTarget] = argv;

  if (!command || !manifestTarget || !reportTarget || argv.length !== 3) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }

  if (command !== "extract" && command !== "validate" && command !== "gate") {
    process.stderr.write(USAGE + "\n");
    return 2;
  }

  const invalidCode = command === "gate" ? 2 : 1;

  let manifest: Manifest;
  try {
    const result = loadManifest(manifestTarget);
    if (!result.ok) return fail(result.errors, invalidCode);
    manifest = result.value;
  } catch (error) {
    return fail([`cannot read manifest "${manifestTarget}": ${(error as Error).message}`], invalidCode);
  }

  if (command === "extract") {
    let text: string;
    try {
      text = readInput(reportTarget);
    } catch (error) {
      return fail([`cannot read response "${reportTarget}": ${(error as Error).message}`], 1);
    }

    const result = extractReport(text, manifest);
    if (!result.ok) return fail(result.errors, 1);
    emit(result.value);
    return 0;
  }

  let raw: unknown;
  try {
    const result = loadReportArgument(reportTarget);
    if (!result.ok) return fail(result.errors, invalidCode);
    raw = result.value;
  } catch (error) {
    return fail([`cannot read report "${reportTarget}": ${(error as Error).message}`], invalidCode);
  }

  const result = validateReport(raw, manifest);
  if (!result.ok) return fail(result.errors, invalidCode);

  emit(result.value);

  if (command === "gate" && result.value.verdict !== "pass") return 1;
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
