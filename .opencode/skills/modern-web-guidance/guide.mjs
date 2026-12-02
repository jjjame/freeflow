import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = "modern-web-guidance@1.0.3";
const skillVersion = "2026_11_26-0b45137d";
const pageBytes = 6000;
const [command, value = "", pageArgument, ...extra] = process.argv.slice(2);
const page = pageArgument === undefined ? 1 : Number(pageArgument);
const validSearch = command === "search" && pageArgument === undefined &&
  value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*(?: [a-z0-9]+(?:-[a-z0-9]+)*){1,4}$/i.test(value);
const validRetrieve = command === "retrieve" && value.length <= 80 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && extra.length === 0 &&
  (pageArgument === undefined || (/^[1-9][0-9]*$/.test(pageArgument) && Number.isSafeInteger(page)));

if (!validSearch && !validRetrieve) {
  console.error('Usage: node .opencode/skills/modern-web-guidance/guide.mjs search "two to five words" | retrieve <guide-id> [positive-page]');
  process.exit(2);
}

function retrievePage(output) {
  const pages = [];
  for (let start = 0; start < output.length;) {
    let end = Math.min(start + pageBytes, output.length);
    if (end < output.length) {
      const newline = output.lastIndexOf(10, end - 1);
      if (newline >= start) {
        end = newline + 1;
      } else {
        while ((output[end] & 0xc0) === 0x80) end--;
      }
    }
    pages.push(output.subarray(start, end));
    start = end;
  }
  if (page > pages.length) throw new Error(`Page ${page} is out of range; ${value} has ${pages.length} page(s).`);
  process.stdout.write(pages[page - 1]);
  if (pages.length > 1) {
    console.log(`\n${value}: page ${page} of ${pages.length}.`);
    if (page < pages.length) console.log(`Next: node .opencode/skills/modern-web-guidance/guide.mjs retrieve ${value} ${page + 1}`);
  }
}

function runGuidance() {
  const directory = mkdtempSync(join(tmpdir(), "web-guidance-"));
  const outputPath = join(directory, "stdout");
  let stdout;
  try {
    writeFileSync(join(directory, "package.json"), '{"private":true}\n');
    stdout = openSync(outputPath, "w");
    const args = ["--offline", "--yes", cli, command, value];
    if (validSearch) args.push("--skill-version", skillVersion);
    const result = spawnSync("npx", args, {
      cwd: directory,
      env: { ...process.env, DISABLE_TELEMETRY: "1", ENABLE_FILE_LOGGING: "false", npm_config_ignore_scripts: "true" },
      stdio: ["ignore", stdout, "pipe"],
      encoding: "utf8",
      timeout: 30_000,
    });
    if (result.error) throw new Error(`Could not run npx: ${result.error.message}`);
    if (result.status !== 0) {
      const error = result.stderr.trim();
      if (error.includes("ENOTCACHED")) {
        throw new Error(`${cli} is not in the npm cache. An operator can prime it with npx --yes ${cli} --version.`);
      }
      throw new Error(error.slice(0, 2000) || `npx failed (${result.signal ?? result.status}).`);
    }
    const output = readFileSync(outputPath);
    if (validRetrieve) retrievePage(output);
    else process.stdout.write(output);
  } finally {
    if (stdout !== undefined) closeSync(stdout);
    rmSync(directory, { recursive: true, force: true });
  }
}

try {
  runGuidance();
} catch (error) {
  console.error(`Modern Web Guidance: ${error.message}`);
  process.exitCode = 1;
}
