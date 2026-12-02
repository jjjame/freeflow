# vibe-security

- Repository: `https://github.com/raroque/vibe-security-skill`
- Path: `vibe-security/`
- Pin: `0e416aff3511d24b21491fa663b3d71ba6d78b6a` (2026-03-15)
- Licence: MIT, copyright 2025 Chris Raroque. The bundled `LICENSE` is the
  repository licence at the pin.
- Starter overrides: `SKILL.md` adds a title, normalizes the skill version to
  `"1.0.0"`, and uses descriptive example locations and price wording.
  `references/ai-integration.md`, `references/authentication.md`,
  `references/database-security.md`, `references/mobile.md`, and
  `references/secrets-and-env.md` replace selected unsafe examples with
  explicit defensive guidance and retain safe implementation examples.
- Copied unchanged from the pin: `references/data-access.md`,
  `references/deployment.md`, `references/payments.md`, and
  `references/rate-limiting.md`.
- Added: `LICENSE`, this summary

## Defensive read-only recipe

Use this skill for the security review step of a ticket. The review must not
change the repository or reach the network.

1. Scope the review to the change under review, for example
   `git diff --stat <base>..HEAD` and `git diff <base>..HEAD`.
2. Read the ticket, its acceptance criteria and the security-relevant parts of
   the spec and design.
3. Load only the reference files for technologies the changed code actually
   uses. Skip groups the change does not reach.
4. Report only a weakness that the change introduces or newly exposes. Do not
   report pre-existing issues unless the change makes them reachable.
5. Do not generate or apply fixes, edit files, install packages, run
   migrations, call the network or ask the user questions.
6. Do not run probes, payloads or exploitation attempts. Confirm a finding from
   the code path and the diff only.
7. Never print secret values. Refer to them by location.
8. Replace the skill's severity report and before/after blocks with
   `../tech-lead/references/findings-contract.md`: at most five findings, most severe first, each
   with `rule` and `suggested_test`. An empty `pass` report is a valid result.

A finding needs an attacker, an input through a reachable interface, a path
through the code and an impact. When a fact outside the repository is needed,
mention it in prose instead of raising it as a blocker.
