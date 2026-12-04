# Runtime, scaffold and limits

Canonical for setup, runtime wrappers, the greenfield verification scaffold, the
test lock and host limits. The PM dispatch, tech lead, Red and Green follow this
file; do not restate it elsewhere.

## Prerequisites

| Tool | Minimum or pin | Why |
|---|---|---|
| OpenCode | 2.4.3 or later | V2 agents, permissions and subagent dispatch |
| Node | 22.13 or later | QA report validation and the guidance CLI |
| Git | 2.41 or later | branch creation, diff ranges, merge-base |
| gh | authenticated, repo write | push, one PR, merge, merge-commit checks |
| jq | installed | PM closeout evidence |
| `ocr` | `@alibaba-group/open-code-review@1.14.8`, provisioned outside the agent | General review file selection and rules only; security review and QA do not use it |
| `opencode-go` | provider access | models below |

Models: `opencode-go/deepseek-v4.1-flash` (tech lead, red, green, reviewers,
QA), `opencode-go/kimi-k3.1-pro` (senior-dev). Review pins are in the reviewer
and security skills; QA pins are in
[acceptance-qa/runners.md](../../acceptance-qa/runners.md).

## Project wrappers

The project owns these executables at the repository root. The tech lead runs
only the ones the PM dispatch names:

| Wrapper | Purpose |
|---|---|
| `scripts/verify-red` | Run the exact failing-test command |
| `scripts/verify-full` | Run the exact test, type-check and lint commands |
| `scripts/runtime-setup` | Install, build or scaffold bootstrap |
| `scripts/runtime-qa-start` | Start the QA app and a disposable database-failure instance |
| `scripts/runtime-cleanup` | Stop both QA instances or remove the QA runtime |
| `scripts/staging-verify` | Wait for and verify the deploy-triggered staging revision |
| `scripts/secrets` | Run the secrets scan |

A wrapper is verify-only, uses the public project interface, accepts no
free-form target or credential arguments, and exits non-zero on failure. Never
create, replace or edit a wrapper. If a required wrapper is missing, return
`needs-info` before changing the tree.

## Runtime order

- `runtime-setup`: after its inputs exist and before the red check, including
  before a Red follow-up that finishes tests after a scaffold-first handoff.
  Repeat after Green if a dependency, lockfile, build or setup input changed.
- `runtime-qa-start`: after the app exists and before every QA round, including
  a recheck, on the current ticket branch. It starts the normal QA app and, when
  a built app exists, a disposable instance whose `DATABASE_URL` is unreachable
  at `http://localhost:5180/` for the database-failure criterion. It must reach
  an observable readiness check for both, or a current external runtime must
  already serve the base URL. It writes `.git/tech-lead/qa-endpoints.json` with
  the normal and failure URLs; use those when present.
- `runtime-cleanup`: after the final passing QA and review and before the merge,
  while the ticket branch is active. It stops both QA instances. It must be
  idempotent and own only this attempt. Never let a cleanup failure replace the
  original reason.
- `staging-verify`: after the merge that triggers deployment, before a
  `staging_criteria` item is accepted. It takes the staging URL and merge SHA,
  waits for the deployed branch and commit to match, checks `/health/live` and
  `/health/ready`, and reports the builder and image digest when Railway
  metadata is available. Exit 3 means still awaiting deployment and maps to
  `staging-pending`; any other non-zero exit is a real staging failure.

Classify a failure from the actual output: a correctable scaffold, setup or
start gap goes to the owning Red or Green worker once; a missing approval or
input is `needs-info`; a transient or host-permission failure is `retryable` or
`human-required` (direct). Quote the failure. Do not loop.

## Verification scaffold

A greenfield or tracer ticket may lack a runner, shared config or dependency
manifest. When the gap is verification rather than product behaviour, the lead
names a minimal scaffold in the first Red brief:

- real test files and signature-only stubs that fail loudly;
- only the dependency manifest or lockfile, runner and effective config, setup
  files, and build prerequisites the tests need;
- a new verification entry point at a path Red may edit.

Derive the scaffold from the approved wrapper and design; add no different
runner or extra tooling. No production implementation. CI, deployment and
production configuration belong to Green. The scaffold is allowed only before
the initial red baseline, never after Green has started.

## Test lock

After Red, record the locked paths and the red head. After Green and after every
fix, compare the locked paths against the red head:

```sh
git diff --name-only "$(cat .git/tech-lead/red-head.txt)"..HEAD -- $(cat .git/tech-lead/lock-paths.txt)
```

The command must print nothing. If Red legitimately changes a locked test during
a route, update `red-head.txt` and `red-lock.txt` before Green continues. Lock
the real test files, runner and effective config, and verification entry points.
Do not lock the dependency manifest or lockfile by default: Green may add a
dependency.

## Limits

- Plain checkout only. A dirty tree, linked worktree or ambiguous branch stops
  the run.
- Normal merge commits only. The done check requires the ticket head to be an
  ancestor of the merge commit; squash and rebase merges are rejected.
- Use the operator-provisioned runner and a trusted, isolated development
  runtime with disposable or synthetic data. Never production or `sudo`.
- A required CI check must be `pass` on the merge commit; `skipping` and
  `neutral` are not passes.
- QA gets one schema repair per attempt.
- The tech lead shell is limited to the wrappers, `git`, `gh`, `jq`, `gitleaks`
  and the QA and guidance tools. It is not an OS sandbox.
