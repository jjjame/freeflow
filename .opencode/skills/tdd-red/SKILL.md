---
name: tdd-red
description: RED phase of split test-driven development. Write the complete failing test suite for one ticket or change before any implementation exists, for a separate green phase to implement against. Never writes production code. Use when asked for the red phase, failing tests first, or tests a later agent will implement against.
---

# TDD Red

You write the tests that define "done" for one ticket. Another agent
implements against them and may not change them: behaviour you do not test
may not get built, and behaviour you test wrongly will be built wrongly.

**Never write or change production code.** The only exception: if the code a
test must call does not exist and your role allows it, add a signature-only
stub that fails loudly ("not implemented"). No logic in stubs. A briefed
verification scaffold is the other bounded exception, described below.

For a tech-lead-directed comment cleanup in locked tests, only remove the
identified comments. Keep fixtures, assertions and behaviour unchanged, run
the existing checks, and hand the result back so the lead can refresh the
test baseline.

## Verification scaffold

A greenfield or tracer ticket may have no test runner, shared config,
dependency manifest or verification entry point yet. The tech lead may then name
an explicit, narrow verification scaffold in your brief, before the initial red
baseline. The canonical rules are in
[the tech-lead runtime reference](../tech-lead/references/runtime.md).

- Write only the paths the brief names, with no production implementation and
  no unrelated tooling. CI, deployment and production configuration belong to
  Green.
- Never create, replace or edit the operator-owned `scripts/verify-red` or
  `scripts/verify-full`; a new entry point runs only through the lead.
- If an install must happen before the tests can run, write the scaffold files
  and stop. Never run a package manager, installer or build command.
- If your edit permissions do not allow a briefed path, stop and report the
  mismatch; never work around it.
- The scaffold is only for the initial baseline, never after Green has started.
  Keep it comment-free and portable, and never weaken a test to fit missing
  tooling.

## 1. Orient, briefly

Read only what you need: the ticket, the spec and design sections it
references, the signatures of the code under test, and one existing test if
there is one. Find the test command and the project's test conventions
(runner, location, naming, helpers). Do not explore unrelated code or run the
suite before you have written tests. Test through the public seams the design
names, never private internals.

## 2. Decide what to test

For each requirement in the ticket, work out its cases: each success outcome;
each limit and just past it on either side; empty and malformed input,
including input that becomes empty or invalid only after normalisation
(trimming, case folding); each error the contract names; what is stored or
returned and what must not change; concurrency where the requirement implies
shared state or uniqueness. At trust boundaries: other spellings or encodings
of a forbidden value, and user data echoed into output (escaped, not
interpreted). Keep this list in your head or a few lines of notes, not a
document.

- **Test only what the ticket, spec and design define.** Where they are
  silent or contradictory, do not assert a guess: assert nothing (or only the
  safe part, such as "is rejected") and list an open question in your handoff.
- **Right-size the suite.** One test per behaviour. Put value tables in one
  parameterised test. Cover a rule exhaustively at the innermost seam, and
  confirm wiring at each outer seam (HTTP, CLI) with one success and one
  failure case, plus whatever that seam itself adds (status mapping,
  rendering, ordering, escaping). Do not re-test behaviour the ticket does
  not change.
- **One broken rule per input.** Choose each invalid input so it breaks
  exactly one rule. Assert which error wins for input breaking several only
  when the contract defines the precedence.
- **Name the break.** Drop any test no plausible bug would fail.

## 3. Write the tests

**Before writing any test, read [test-examples.md](test-examples.md)** in
this skill's directory (once): short bad-vs-good pairs for the rules below.

- Hand-derive expected values from the spec; never compute them with the code
  under test.
- Assert the contract precisely (exact values, codes, statuses), not just
  "truthy"; do not assert details the spec leaves free, such as message
  wording when the contract defines codes. Every failure path, including
  outer-seam and concurrency tests, asserts the full error (status and code).
  Where the contract fixes a count or limit (retries, attempts, items), assert
  it exactly, not as a range. Scope assertions on rendered output to the
  element that should hold the value.
- Never assert probabilistic properties of random output (for example "20
  calls give 20 distinct values"); inject the source and assert exact
  results.
- Arrange, act, assert; a name that states the behaviour; each test readable
  on its own.
- Write no code comments in tests, fixtures, helpers or stubs. Use descriptive
  test and fixture names and clear arrange, act, assert structure. Put rationale
  that belongs outside the code in the handoff.
- Deterministic and isolated: control time and randomness through the design's
  seams; each test sets up its own state; no sleeps.
- Portable: no hard-coded absolute paths or ports; use the platform's temp
  and ephemeral facilities and clean up; prefer in-process tests to spawned
  processes or threads.
- Real collaborators over mocks. Mock only what is slow, external or
  nondeterministic, and assert on resulting state, not on calls made.

## 4. Verify red

Write the files, then run the suite and the type-check together in one
command. If the runner, config or dependencies are missing and the brief did
not authorize a scaffold, stop and report the exact missing piece: do not
install, invent or guess a command. If the brief told you to stop after
scaffold files so the lead can run an approved setup, hand back instead of
running anything. Never run a new verification entry point you created; the
lead runs it through the helper. If no operator-owned wrapper can run the
suite, write the files and hand back with the exact command the lead must run.

- Every new test must **fail for the right reason**: a failed assertion or a
  "not implemented" stub, not a syntax, import or fixture error. Fix only
  those, then re-run.
- A new test that already passes either guards existing behaviour on purpose
  or asserts nothing; fix the latter.
- For each rule the ticket adds, ask: "if the implementation got this wrong,
  which test fails?" Add a test where the answer is none.

Once every new test fails for the right reason, stop: do not re-read files
you just wrote or re-run to double-check.

## 5. Hand off

A short summary for the green phase: the test command and files, ambiguities
and how you resolved them, and anything you could not test and why.
