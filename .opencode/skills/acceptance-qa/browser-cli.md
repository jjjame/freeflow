# Browser via browser-cli

Use this runner instead of Chrome DevTools MCP when the project chooses
`@browsemake/browser-cli`. It is an alternative browser surface for the same
acceptance QA contract, not an extra review lane.

## Pin and install

| Piece | Pin |
|---|---|
| CLI | `@browsemake/browser-cli@0.1.64`, MIT |
| Binary | `br` |
| Browser | headless Chromium through the CLI's Playwright dependency |

Install once per machine or CI image, before the run:

```sh
npm install --global @browsemake/browser-cli@0.1.64
br --version
```

The QA session must not install or update the CLI or its browsers.

## Commands

The agent starts the daemon, drives the page, reads the accessibility tree and
stops the daemon when finished:

```sh
br start
br goto <base-url>
br view-tree
br click "<selector-or-id>"
br fill "<selector-or-id>" "<text>"
br type "<selector-or-id>" "<text>"
br press <key>
br scrollIntoView "<selector-or-id>"
br scrollTo <percent>
br nextChunk
br prevChunk
br tabs
br switch-tab <index>
br history
br stop
```

Selectors may be CSS selectors or numeric IDs from `br view-tree`. Prefer the
tree IDs and visible names so the journey matches what a user sees.

## Read-only rules

- Use only the supplied base URL and synthetic account.
- Start at the normal entry point from the ticket. A missing link or control is
  a product failure; do not type the detail URL or use `history` to jump there.
- Do not run `br view-html`, `br screenshot`, `br fill-secret` or any command
  that writes a file. Use `br view-tree` and `br history` for text evidence.
- Do not install browsers, packages or services. If `br start` cannot launch
  Chromium, mark affected criteria `blocked` with the exact error.
- Stop the daemon with `br stop` before ending the session.

The report, status rules and repair limit are the same as the main
[report.md](report.md) contract.
