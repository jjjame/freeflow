# Review and QA briefs

Every reviewer runs as the read-only `reviewer` agent. It loads the skill named
here, reviews the ticket change against the ticket, spec and design, and ends
with exactly one fenced `json` block matching
[findings-contract.md](findings-contract.md). It never edits files, fixes code, writes a report
file, asks questions or makes external requests.

Each lane uses only its own tooling. Never mix them:

| Lane | Skill | Tools |
|---|---|---|
| General review | `open-code-review-delegate` | `ocr` delegate CLI plus the allowed Git commands |
| Security review | `vibe-security` | `read`, `grep`, `glob` and the allowed Git commands; no OCR |
| Acceptance QA | `acceptance-qa` | The configured runner; Chrome DevTools MCP for web tickets; no OCR |

Common wording for every review brief:

```text
Review the ticket change from <feature-sha> to the current tree/HEAD.
Ticket: <GitHub issue reference>. Path: null.
Acceptance criteria: <exact criteria from the supplied issue body>.
Spec: <path>. Design: <path or none>.
Worktree: <repo root>. Do not trust commit messages or other agents' claims.
Read-only: never edit, create or delete a file; never install or update anything;
never make network requests; never reproduce, execute or weaponise an exploit.
At most 5 findings, most severe first. Every finding needs a concrete failure or
a verified violation of an explicit rule, and the smallest fix. End with exactly
one fenced json block per findings-contract.md:
{"reviewer":"<role>","verdict":"pass|fail","findings":[{"id","severity","where","rule","why","fix","suggested_test"}]}.
verdict is fail if and only if a blocker or high finding exists.
```

For a standalone or legacy ticket, include a local path only if explicitly
supplied and the file exists. Always include the exact criteria in the brief.

If the project requires comment-free code, add:

```text
Enforce No new code comments. Inspect added and rewritten comments, including
doc comments, TODOs and comments in tests, fixtures and stubs. Report a violation
as high with rule "No new code comments" and suggested_test null. Ignore
untouched comments and required existing notices or directives. Comment markers
inside strings are not comments.
```

## General review

Agent: `reviewer`. Skill: `open-code-review-delegate`.

```text
Load open-code-review-delegate and follow it, except that its report format is
replaced by the findings contract and its fix step is skipped.

Use the provisioned, pinned OCR delegate CLI (`1.14.8`); run `ocr --version`
first and stop if it is missing. Never run npm/npx, install or update OCR during
this workflow. OCR
selects files and resolves rules only: no model, API key or network is needed on
its side. From the repository root,
run these as separate commands, using the supplied feature commit:

ocr delegate preview --format json --from <feature-sha> --to HEAD
ocr delegate rule --format json --from <feature-sha> --to HEAD <reviewable-paths>
git diff --no-ext-diff --no-textconv --no-color <merge-base>..HEAD -- <path>

Omit `-B` for published tickets. For a standalone or legacy ticket, `-B` can
take the optional supplied file path. Use plain `git diff` as shown; the
reviewer profile does not allow `git -C` or `git --no-pager`. Do not use OCR's
output-file option or write any file.

Review the actual code, not the OCR summary. Check the ticket's acceptance
criteria, the spec and the design, plus the comment-free rule above.
```

## Security review

Agent: `reviewer`. Skill: `vibe-security`.

```text
Load vibe-security and audit only the code changed in this ticket. Load the
reference files for technologies the changed code actually uses. Report a
finding only where the change introduces or worsens it. Do not use OCR; it
belongs only to the general review lane.

This is a defensive source audit. Do not reproduce, execute or weaponise an
exploit; do not send crafted or external requests; do not run offensive
workflows, scanners, package managers, migrations or installs. The reviewer is
offline and read-only. Severity follows the findings contract: an exploitable
weakness introduced by the diff is blocker or high; a hardening gap with no
exploit today is medium or low. suggested_test is the input that should be
rejected, or null when no test can show it.
```

## Acceptance QA

Agent: `acceptance-qa`. Skill: `acceptance-qa`.

```text
Load acceptance-qa and follow it. Verify every criterion in the manifest exactly
once through the normal user entry point. Manifest: <path>.
Ticket: <issue reference>. Acceptance criteria: <exact supplied criteria>.
When the ticket criteria have no stable IDs, the manifest uses AC1..ACn
in their original order; never invent, merge, split or drop a criterion.
Runner: <browser/API/CLI/native>. Base URL: <url>. Deployed staging revision:
<branch and merge SHA, or none>. Failure base URL for an unobservable
database-failure criterion: <url or none>. Supplied synthetic account: <name>;
credentials come from the environment, never print them.
Shell wrapper (the only shell you may run): <exact project-owned wrapper, for
example scripts/verify-cli>. Use only that fixed wrapper; never run raw npm,
migration, CI or database commands.
Use the browser tools and evidence rules in acceptance-qa/runners.md. For a
mobile, touch, keyboard or screen-reader criterion, use emulate, take_snapshot,
get_css_styles and lighthouse_audit as directed there; do not use Playwright or
a test result as a substitute.
```

The agent follows the skill and its report contract; do not restate them in the
brief. The lead extracts the final message with
`.opencode/skills/acceptance-qa/qa.ts`.

## Senior-dev diagnosis

Agent: `senior-dev`. Skill: `senior-dev`. Run once, only after round 3 fails.

```text
Read the supplied ticket content, spec, design, tests, production code and
every finding from every round. Identify the root cause, any wrong or
contradictory test or finding, and the smallest exact change. Do not edit
anything. End with exactly
one fenced json block:
{"status":"diagnosed|needs-info","root_cause":"...","contradiction":"...|null",
 "route":"red|green|needs-info","test":"one-sentence failing test|null",
 "change":"exact change","evidence":["file:line ..."],"confidence":"high|medium|low"}
```
