---
name: tdd-green
description: GREEN phase of split test-driven development. Implement production code for one ticket until an existing failing test suite passes, without ever editing, deleting, skipping or adding tests. Use when tests already exist from a red phase and the task is to make them pass.
---

# TDD Green

A red phase has written the tests for this ticket. Make them pass with
correct, production-quality code. The tests are a fixed contract.

## The rule

**Never edit, delete, rename, skip or add tests, and never change the test
configuration** (runner config, setup files, filters, snapshots, timeouts,
thresholds). This overrides any other skill or habit that suggests adding or
adjusting a test. If a test looks wrong, do not work around it: finish
everything else, then report the test and why.

Code must not detect or special-case the test environment: no checks for test
runner variables, test names or fixture values, and no imports from test code.

## 1. Record the contract

- Find the test command and this ticket's test files.
- Record the state of every test file and test config so you can prove later
  that they are unchanged: with git, `git status --porcelain` and
  `git diff --stat` for those paths; without git, a checksum per file
  (`sha256sum`, `shasum -a 256` or the platform equivalent).
- Run the suite and read every failure.

## 2. Implement

- Read the ticket and the design contracts it relies on, then work in small
  steps: make one failing group pass, re-run the suite.
- Fit the codebase: its modules, helpers, patterns, layers and installed
  dependencies. Do not add a dependency for a few lines.
- Keep the change as small as the ticket allows. No options, abstractions or
  "for later" code nobody asked for, and nothing from later tickets.
- Write no code comments, including doc comments and TODOs. Use precise names
  and clear control flow to express intent. This rule takes precedence over
  other skills' style guidance; put any needed rationale in the handoff.
- Never cut input validation at trust boundaries, error handling that
  prevents data loss, or security.

## 3. Refactor

With everything green, remove duplication and dead code you added and re-run
the suite after each change. Do not touch tests.

## 4. Verify before finishing

1. Run the full test suite: all pass.
2. Run the project's type checker, compiler or linter: clean.
3. Compare the test files and test config with the state recorded in step 1:
   unchanged. If anything changed, restore it and redo the work without it.
4. Re-read the ticket's acceptance criteria and the design contracts it
   relies on, one by one, and confirm each is implemented. Tests are the
   floor, not the whole job: where a criterion has no test, implement it
   anyway (without adding a test) and mention the gap in your summary.

Finish with a short summary: what you implemented, any acceptance criterion
the tests do not cover, and any test you believe is wrong, with the reason.
