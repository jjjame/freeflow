# Project starter

A stack-neutral template for taking a new project from a rough idea to
reviewed, accepted delivery. It contains the discovery skills, the delivery
skills, review and security skills, the findings contract and the project
conventions. It deliberately does not choose an application stack: the technical
design chooses it.

## Quickstart

### 1. Check prerequisites

| Tool | Version | Needed for |
|---|---|---|
| OpenCode | 2.4.3 or newer | Discovery and delivery agents |
| Node.js | 22.13 or newer | Acceptance QA and web guidance scripts |
| Git | 2.41 or newer | Project history and the Alibaba review CLI |
| GitHub CLI (`gh`) | 2.94 or newer | Publishing tickets and coordinating delivery on GitHub |
| jq | installed | PM closeout evidence |

General review needs the external Alibaba CLI. Browser QA needs Chrome DevTools
MCP on browser tickets. Setup is in the
[review skill](.opencode/skills/open-code-review-delegate/SKILL.md) and the
[QA runners](.opencode/skills/acceptance-qa/runners.md).

### 2. Start a new project

On [GitHub](https://github.com/jjjame/project-starter), select **Use this
template** and clone the resulting project. To start from a local checkout
instead, clone the starter and export its committed files into a new directory:

```sh
gh repo clone jjjame/project-starter
cd project-starter
mkdir ../new-project
git archive --format=tar HEAD | tar -xf - -C ../new-project
cd ../new-project
git init -b main
```

The starter is private; authenticate with a GitHub account that has access.
The export includes `.opencode/` and `.gitignore` and starts your project with
its own Git history. Record your starting point with `git add .` and
`git commit -m "Initialize project from starter"`.

### 3. Discovery: idea to GitHub epic

From the project root, run `opencode .`, connect a model provider if needed,
and select the `discovery` agent. Give it a short description of what you want
to build. Discovery runs each stage below in its own child session, in order.
Answer questions and review drafts in the main Discovery session:

1. **Interview** — clarify the problem, users, rules, failures, data,
   operations and scope. Output: `docs/<feature-slug>/decisions.md`.
2. **Spec** — write testable requirements, edge cases and the production
   baseline. Output: `docs/<feature-slug>/spec.md`.
3. **Design** — choose the stack, architecture, data model, environments,
   delivery, testing, security and operations. Output:
   `docs/<feature-slug>/design.md`.
4. **Tickets** — slice the approved spec into ordered vertical slices, tracer
   bullet first. Drafts and their index live in `docs/<feature-slug>/tickets/`.
5. **Publish** — use [`publish-tickets`](.opencode/skills/publish-tickets/SKILL.md)
   to upload the approved tickets as a GitHub epic and sub-issues with
   dependencies and workflow labels.

Approve each artifact before moving on. When you're ready to publish, configure
your project's GitHub remote, sign in with `gh`, and commit and push the
approved spec and design. Keep ticket drafts and their index local and
uncommitted; the starter ignores new files in the ticket directory. Previously
tracked files are unaffected by the ignore rule.

Discovery shows the target repository and exact upload plan. Confirm that plan
separately from ticket approval before the publish child makes any GitHub
writes. After verifying publication, the publisher removes the local drafts.
Discovery returns the epic URL: the GitHub epic and its sub-issues are now the
source of truth for delivery.

### 4. Project Manager: epic to delivery

Start the `project-manager` agent in OpenCode, or run it non-interactively from
the project root:

```sh
opencode run --agent project-manager "$(cat deliver.txt)"
```

Create `plan.txt` and `deliver.txt` with the prompts for your project, using the
example in the [PM skill](.opencode/skills/project-manager/SKILL.md). Include the epic URL,
branch, verification wrappers, runtime wrappers, exact check names and the
separate operator authorizations for commits, pushes, PR creation and merging.

Run a read-only plan first with `Mode: dry-run`. Resume after an interruption by
running the same prompt with `Mode: resume`; the PM reconciles from GitHub, so
no local checkpoint is needed.

PM hands one ticket at a time to the tech lead using the exact GitHub issue
body. No local ticket files or index are needed. `tdd-red` writes the failing
tests, and `tdd-green` implements against them. The tech lead coordinates
general review with `open-code-review-delegate`, security review with
`vibe-security`, and acceptance QA through the normal user entry point. The tech
lead can escalate repeated review failures to `senior-dev`. PM verifies merge
and CI evidence before closing a ticket. The closeout command also resumes a
partially written close without duplicating comments. The PM helpers are bash
and need `gh`, `git` and `jq`; they do not need Node.

### Project wrappers

The tech lead runs no project package manager, test runner or build tool. The
project owns these executables at its root:

| Wrapper | Purpose |
|---|---|
| `scripts/verify-red` | The exact failing-test command |
| `scripts/verify-full` | The exact test, type-check and lint commands |
| `scripts/runtime-setup` | Install, build or scaffold bootstrap |
| `scripts/runtime-qa-start` | Start the app for QA |
| `scripts/runtime-cleanup` | Stop or remove the QA runtime |
| `scripts/secrets` | The secrets scan |

A wrapper is verify-only, uses the public project interface, accepts no
free-form target or credential arguments, and exits non-zero on failure. The
operator adds the wrappers from the approved design before the first ticket; the
tech lead and workers never create or edit them. The PM dispatch names the ones
that exist. The canonical rules are in
[`tech-lead/references/runtime.md`](.opencode/skills/tech-lead/references/runtime.md).

Browser acceptance QA uses the preprovisioned Chrome DevTools MCP and Chrome
from the [QA runners](.opencode/skills/acceptance-qa/runners.md).

## Workflow references

- [General review](.opencode/skills/open-code-review-delegate/SKILL.md) and
  [security review](.opencode/skills/vibe-security/SOURCE.md): external pins and
  read-only recipes.
- [Acceptance QA report](.opencode/skills/acceptance-qa/report.md) and
  [findings contract](.opencode/skills/tech-lead/references/findings-contract.md):
  what a valid report contains.
- [GitHub ticket workflow](.opencode/skills/publish-tickets/workflow.md):
  ticket labels and transitions.
- [Modern Web Guidance](.opencode/skills/modern-web-guidance/SKILL.md):
  browser guidance for Red and Green.

### Optional: prime the browser guidance cache

An operator can run this once with npm registry access and the same writable
npm cache used by the OpenCode service (including `NPM_CONFIG_CACHE` if set):

```sh
npx --yes modern-web-guidance@1.0.3 --version
```

The tech lead and `tdd-green` use only `search` and `retrieve` with
`.opencode/skills/modern-web-guidance/guide.mjs`. The launcher uses the cached
package offline, disables telemetry and runs outside the project so npm does not
resolve a project-local executable.

## Checks

The starter has no application checks. Add the project's format, lint,
type-check, test and build commands from the design, and run the same commands
in CI. The delivery wrappers call those commands; the tech lead and PM never
invent one.

Validate a QA report directly:

```sh
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts validate criteria.json report.json
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts gate criteria.json report.json
```

## What needs project-specific configuration

Record these in `docs/<feature-slug>/design.md` and wire them into CI before
delivery:

- language, framework, package manager and runtime versions;
- build, format, lint, type-check and test commands, including how to run one
  test and the red command used before implementation;
- the six project wrappers above, with their exact commands and exit rules;
- test database, fixtures, seed data, migration commands, the locked test and
  test-config paths, and the locked verification entry points;
- CI provider, required checks, branch protection and deploy workflow, plus the
  exact required check names used to verify a merge commit;
- local, staging and production environments, configuration and secrets;
- the feature branch and base branch, the explicit commit, merge, PR and push
  authorizations in the tech lead brief;
- browser QA base URL, synthetic accounts, fixtures, viewport and native
  runners;
- the QA criterion manifest and the fixed public runner wrapper, for example
  `scripts/verify-api` or `scripts/verify-cli`;
- observability, health checks, backups and restore drill;
- the model or provider used by the discovery, reviewer and delivery agents,
  if the default pins do not match your OpenCode setup;
- dependency-audit and secrets-scan versions pinned in the CI image.

## Layout

```
AGENTS.md                         project conventions for agents
README.md                         this file
.opencode/agents/                 discovery, delivery and review agents
.opencode/skills/                 discovery, delivery, review and third-party skills
docs/<feature-slug>/              created by discovery: specs, designs and ticket drafts
```

Third-party skills keep their upstream `LICENSE` and a portable `SOURCE.md`
with the original pin.
