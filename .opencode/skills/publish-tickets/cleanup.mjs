import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const draftPattern = /^([a-f0-9]{40}|[a-f0-9]{64}):(README\.md|[0-9]{2}-[a-z0-9]+(?:[-_][a-z0-9]+)*\.md)$/;
const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith("GIT_")),
);

function git(command, ...args) {
  const result = spawnSync("git", ["--no-replace-objects", "--literal-pathspecs", command, ...args], {
    encoding: "utf8",
    env: gitEnv,
  });
  if (result.error || result.status !== 0) {
    const detail = result.error?.message || result.stderr.trim() || `exit ${result.status ?? result.signal}`;
    throw new Error(`git ${command} failed: ${detail}`);
  }
  return result.stdout;
}

function sameEntry(original, current) {
  return original.dev === current.dev && original.ino === current.ino;
}

function preflight(slug, approved) {
  if (!slugPattern.test(slug ?? "") || approved.length === 0) {
    throw new Error("Usage: node .opencode/skills/publish-tickets/cleanup.mjs <feature-slug> <hash>:<name> ...");
  }
  const directory = `docs/${slug}/tickets`;
  const names = new Set();
  const drafts = approved.map((arg) => {
    const match = draftPattern.exec(arg);
    if (!match) throw new Error(`Invalid approved draft: ${JSON.stringify(arg)}`);
    const [, hash, name] = match;
    if (names.has(name)) throw new Error(`Duplicate approved draft: ${name}`);
    names.add(name);
    return { name, hash, path: `${directory}/${name}` };
  });

  const root = realpathSync(process.cwd());
  if (realpathSync(git("rev-parse", "--show-toplevel").slice(0, -1)) !== root) {
    throw new Error("Run cleanup from the Git project root");
  }

  const parents = [];
  let path = root;
  for (const part of ["docs", slug, "tickets"]) {
    path = join(path, part);
    const stat = lstatSync(path, { bigint: true });
    if (!stat.isDirectory()) throw new Error(`Expected a real directory: ${path}`);
    parents.push({ path, stat });
  }

  for (const draft of drafts) {
    draft.stat = lstatSync(draft.path, { bigint: true });
    if (!draft.stat.isFile()) throw new Error(`Expected a real file: ${draft.path}`);
    if (git("hash-object", "--no-filters", "--", draft.path).trim() !== draft.hash) {
      throw new Error(`Content hash mismatch: ${draft.path}`);
    }
  }

  const paths = drafts.map((draft) => draft.path);
  const tracked = git("ls-files", "--with-tree=HEAD", "-z", "--", ...paths);
  if (tracked) throw new Error(`Draft is tracked in the Git index or HEAD: ${tracked.split("\0", 1)[0]}`);

  drafts.sort((a, b) => Number(a.name === "README.md") - Number(b.name === "README.md"));
  return { drafts, parents };
}

function main() {
  const [slug, ...approved] = process.argv.slice(2);
  let removed = 0;
  let drafts = [];
  try {
    const planned = preflight(slug, approved);
    drafts = planned.drafts;
    for (const draft of drafts) {
      for (const parent of planned.parents) {
        const current = lstatSync(parent.path, { bigint: true });
        if (!current.isDirectory() || !sameEntry(parent.stat, current)) {
          throw new Error(`Directory changed after preflight: ${parent.path}`);
        }
      }
      const current = lstatSync(draft.path, { bigint: true });
      if (!current.isFile() || !sameEntry(draft.stat, current) || draft.stat.ctimeNs !== current.ctimeNs) {
        throw new Error(`Draft changed after preflight: ${draft.path}`);
      }
      unlinkSync(draft.path);
      removed++;
      console.log(`Removed: ${draft.path}`);
    }
  } catch (error) {
    console.error(`Cleanup stopped: ${error.message}`);
    if (removed === 0) console.error("No drafts removed.");
    for (const draft of drafts.slice(removed)) console.error(`Not removed: ${draft.path}`);
    process.exitCode = 1;
  }
}

main();
