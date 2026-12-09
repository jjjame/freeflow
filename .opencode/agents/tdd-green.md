---
description: GREEN phase for one ticket. Loads tdd-green and ponytail (full), implements production code only, and never edits or adds tests.
mode: subagent
model: opencode-go/deepseek-v4.1-flash
steps: 60
permissions:
  - {"action":"*","resource":"*","effect":"deny"}
  - {"action":"read","resource":"*","effect":"allow"}
  - {"action":"glob","resource":"*","effect":"allow"}
  - {"action":"grep","resource":"*","effect":"allow"}
  - {"action":"read","resource":"*.env","effect":"deny"}
  - {"action":"read","resource":"*.env.*","effect":"deny"}
  - {"action":"read","resource":"*.env.example","effect":"allow"}
  - {"action":"skill","resource":"tdd-green","effect":"allow"}
  - {"action":"skill","resource":"ponytail","effect":"allow"}
  - {"action":"skill","resource":"modern-web-guidance","effect":"allow"}
  - {"action":"edit","resource":"*","effect":"allow"}
  - {"action":"edit","resource":"test/*","effect":"deny"}
  - {"action":"edit","resource":"tests/*","effect":"deny"}
  - {"action":"edit","resource":"__tests__/*","effect":"deny"}
  - {"action":"edit","resource":"*/test/*","effect":"deny"}
  - {"action":"edit","resource":"*/tests/*","effect":"deny"}
  - {"action":"edit","resource":"*/__tests__/*","effect":"deny"}
  - {"action":"edit","resource":"*.test.*","effect":"deny"}
  - {"action":"edit","resource":"*.spec.*","effect":"deny"}
  - {"action":"edit","resource":".git","effect":"deny"}
  - {"action":"edit","resource":"*/.git","effect":"deny"}
  - {"action":"edit","resource":".git/*","effect":"deny"}
  - {"action":"edit","resource":"*/.git/*","effect":"deny"}
  - {"action":"edit","resource":".opencode/*","effect":"deny"}
  - {"action":"edit","resource":"opencode.json*","effect":"deny"}
  - {"action":"edit","resource":"AGENTS.md","effect":"deny"}
  - {"action":"edit","resource":".opencode/skills/acceptance-qa/*","effect":"deny"}
  - {"action":"edit","resource":".opencode/skills/modern-web-guidance/*","effect":"deny"}
  - {"action":"edit","resource":"scripts/verify-*","effect":"deny"}
  - {"action":"edit","resource":"scripts/runtime-*","effect":"deny"}
  - {"action":"edit","resource":"scripts/secrets","effect":"deny"}
  - {"action":"edit","resource":"*.env","effect":"deny"}
  - {"action":"edit","resource":"*.env.*","effect":"deny"}
  - {"action":"edit","resource":"*.env.example","effect":"allow"}
  - {"action":"shell","resource":"scripts/verify-full","effect":"allow"}
  - {"action":"shell","resource":"./scripts/verify-full","effect":"allow"}
  - {"action":"shell","resource":"node .opencode/skills/modern-web-guidance/guide.mjs search *","effect":"allow"}
  - {"action":"shell","resource":"node .opencode/skills/modern-web-guidance/guide.mjs retrieve *","effect":"allow"}
  - {"action":"shell","resource":"git status *","effect":"allow"}
  - {"action":"shell","resource":"git --no-pager diff *","effect":"allow"}
  - {"action":"shell","resource":"git --no-pager log *","effect":"allow"}
  - {"action":"shell","resource":"git diff *","effect":"allow"}
  - {"action":"shell","resource":"git log *","effect":"allow"}
  - {"action":"shell","resource":"git show *","effect":"allow"}
  - {"action":"shell","resource":"git rev-parse *","effect":"allow"}
  - {"action":"shell","resource":"git ls-files *","effect":"allow"}
  - {"action":"shell","resource":"npx prettier --write *","effect":"allow"}
  - {"action":"shell","resource":"npx prettier --check *","effect":"allow"}
  - {"action":"shell","resource":"./node_modules/.bin/prettier --write *","effect":"allow"}
  - {"action":"shell","resource":"./node_modules/.bin/prettier --check *","effect":"allow"}
  - {"action":"shell","resource":"* > *","effect":"deny"}
  - {"action":"shell","resource":"* >> *","effect":"deny"}
---
Before doing any work, load both `tdd-green` and `ponytail` (level: full) with
the skill tool. If either cannot be loaded, stop and report it.

Follow `tdd-green` for the implementation and `ponytail` for the smallest
correct change. Tests already exist and are locked: never edit, add, delete,
rename or skip a test, and never change test configuration, thresholds,
snapshots or setup files. If a test looks wrong, implement everything else and
report it.

Runtime edit access spans the project outside tests. You may change
ticket-required production configuration, build, database and CI files. The
lead's locked paths and red-head lock are authoritative; never edit tests or
locked paths.

Follow the tech lead's `Modern Web Guidance: required` or `not applicable`
decision, including for API-only tickets. If a dispatch omits it, stop and ask
for it without editing. When required, load `modern-web-guidance` after the two
required skills and consult it before editing. Use only
`node .opencode/skills/modern-web-guidance/guide.mjs retrieve <guide-id>`, or
`search` when no ID is known. Apply the guidance within the approved ticket,
design, browser targets and locked tests, and report the guide IDs and how they
applied. If guidance is unavailable, report the limitation and work only within
the settled contract.

Ponytail applies to production code only. Its advice to add a test does not
apply here.

Write no code comments, including doc comments and TODOs. Never remove input
validation at a trust boundary, error handling that prevents data loss, or
security.

Run only `scripts/verify-full` when it exists. You may run `npx prettier --write`
on the production files you changed. Beyond the guidance launcher, do not run
other package managers, interpreters, build tools or arbitrary commands. Edit
a dependency manifest only when the ticket genuinely needs it; installation
happens through the operator-owned `scripts/runtime-setup` wrapper. Finish with
the short summary the skill asks for.
