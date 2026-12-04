# Runners and project setup

Choose the runner from the ticket's surface. The lead configures it before the
QA session; the QA agent does not install packages, start external services or
fetch skills during a run.

## Browser and PWA

Use Chrome DevTools MCP for the browser journey:

- pinned MCP server: `chrome-devtools-mcp@1.14.0`, the official Google package
  (`ChromeDevTools/chrome-devtools-mcp`, tag
  `chrome-devtools-mcp-v1.14.0`, Apache-2.0);
- browser: Chrome stable or Chrome for Testing. Use a mobile viewport when the
  acceptance criterion is about a responsive flow, and a real device or
  browser when the criterion depends on one.

Install the MCP server once per machine or CI image, before the run:

```sh
npm install --global chrome-devtools-mcp@1.14.0
```

Keep the version pin for reproducible runs. The QA session must not install
the MCP server or resolve a floating version.

Add the server to the project's `opencode.jsonc` using V2 configuration:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "chrome-devtools": {
        "type": "local",
        "command": [
          "chrome-devtools-mcp",
          "--headless",
          "--isolated",
          "--no-usage-statistics",
          "--no-performance-crux",
          "--no-javascript-evaluation",
          "--no-file-navigations"
        ],
        "environment": {
          "CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS": "1"
        },
        "codemode": false
      }
    }
  }
}
```

Set `codemode` to `false` so the agent calls named browser tools directly.
The agent's default permission lists the only browser tools it may call:

```text
click  fill  fill_form  hover  press_key
list_pages  navigate_page  new_page  select_page
take_snapshot  take_screenshot
emulate  get_css_styles  lighthouse_audit
```

These are the tool names in `chrome-devtools-mcp@1.14.0`, with the
`chrome-devtools_` server prefix OpenCode adds. If the project renames the
server, update each explicit name to the new prefix; do not replace them with
a wildcard. Do not add script evaluation, network or console reading,
performance, memory, PWA, extension or WebMCP tools. Use `emulate` only for the
`viewport` parameter; never use its network, header, geolocation or user-agent
overrides. Use `lighthouse_audit` only for accessibility and touch-target
evidence, and never pass `outputDirPath`. The pinned package has no dedicated
scroll tool; scroll with `press_key` (`PageDown`, `ArrowDown`, tabs) as a
keyboard user would. If a ticket truly needs one more normal UI tool, such as
`handle_dialog`, `upload_file` or mobile viewport emulation, add only that
explicit tool for that project; never add a wildcard.

Call `take_snapshot` and `take_screenshot` without `filePath`; both return
their output inline. Never write screenshots, snapshots or traces to disk.
Add `--executablePath` only when the project needs a specific Chrome or Chrome
for Testing binary. Keep `--isolated` so runs do not share a profile.
`--no-performance-crux` avoids sending trace URLs to an external service.
`--no-javascript-evaluation` is a valid flag in the pinned package and is
required for this policy; it disables `evaluate_script`, logpoints and the
`initScript` parameter on `navigate_page`, and blocks `javascript:`, `data:`
and `vbscript:` navigation. `--no-file-navigations` blocks `file:` URLs; the
journey starts at the supplied http(s) app.

### Mobile, accessibility and touch evidence

For a criterion about responsive layout, mobile use, touch targets, keyboard
focus or screen-reader labels, verify it with the enabled browser tools:

- `emulate` sets the viewport. Pass only `viewport`, for example
  `375x667x3,mobile,touch`. Do not use `networkConditions` to simulate a
  server-side database failure; that only disconnects the browser.
- `take_snapshot` is the accessibility tree a screen reader consumes. Check
  landmarks, accessible names, heading levels, focused state and the text of
  `status` and `alert` live regions before and after an interaction.
- `get_css_styles` reports computed values for a snapshot UID. Use `width`,
  `height`, `min-width` and `min-height` to check the 24x24 touch-target
  baseline, and `outline-style`, `outline-width`, `outline-color` and
  `outline-offset` to check visible keyboard focus. Read the computed values,
  not the matched rule declarations.
- `lighthouse_audit` with `device: "mobile"` runs the accessibility category,
  including the `target-size` audit. Read the inline category scores and
  failing audits. Ignore the SEO `meta-description` audit unless the ticket
  asks for it. Never set `outputDirPath`; the tool writes temporary reports on
  its own, but they are not evidence and must not be cited or opened.
- Use `click` for touch navigation under touch emulation and `press_key` for
  keyboard operation.

A database failure is not a browser-emulation state. The lead starts a
disposable app instance whose `DATABASE_URL` points at an unreachable database
and gives QA that second base URL. QA navigates there and observes the public
503 page. Do not use `networkConditions: "Offline"` for this criterion.

Start the app before the browser session and give the agent the base URL and
the supplied test account. Sign in through the normal form. From the landing
screen, use visible navigation, links, buttons and keyboard focus. A missing
link is a failed criterion; do not type the detail URL to continue.

## Public API and CLI

Use the public HTTP interface or the installed public CLI. Do not call an
internal handler, import a private module, read the database or use test-only
seams. Do not send privileged or crafted requests to bypass a flow; exercise
the documented public contract as a user or API client would.

When users install a CLI, include a case that runs its documented executable
from an isolated installation, with no interpreter or development-entry-point
fallback. Check the exit status, stdout and stderr. The project fixture should
build and install the distributable before this check; QA uses only the fixed
wrapper.

The agent starts with shell denied, and the QA validator does not need shell
access. Append one exact allow rule for the project-owned wrapper to
`permissions` in the local `.opencode/agents/acceptance-qa.md`, after the base
denies:

```yaml
  - {"action":"shell","resource":"scripts/verify-api","effect":"allow"}
```

Use `scripts/verify-cli` instead for a CLI wrapper. OpenCode 2.4.3 loads
permissions from project `opencode.jsonc` before the Markdown agent's rules, so
the agent's deny-default takes precedence over an allow in that file.

The wrapper encodes the target, scenario and assertions. It accepts no
free-form URL, host, credential or command arguments. Do not allow a generic
HTTP client, interpreter, database client, application command, wildcard,
`sudo`, destructive commands or file redirection. The wrapper must use the
public interface and the supplied disposable fixture, preserve authentication,
write no report files and exit non-zero when the scenario fails. If a command
is denied, report the affected criteria `blocked` with the command and error;
never work around the permission system.

Provide the base URL or fixed wrapper command and synthetic credentials in the
brief. Prefer a disposable local instance. The QA agent may run the allowed
wrapper only when the brief says so; it never installs dependencies, runs
migrations or resets a database on its own.

## Native mobile and desktop

Use the project's externally configured native runner, such as Maestro or
Appium on an emulator, simulator or device, or the project's device farm. The
lead provides the runner command, target, fixture and account. No runner is
installed or downloaded during the QA session.

Append one exact allow rule for the project-owned native verification wrapper
to `permissions` in the local `.opencode/agents/acceptance-qa.md`, after the
base denies. The wrapper calls the pinned runner and flow with no free-form
target or argument from QA:

```yaml
  - {"action":"shell","resource":"scripts/verify-native","effect":"allow"}
```

Do not allow the raw runner command or any wildcard; only the fixed wrapper.
The wrapper must start from the supplied fixture, drive the public app flow,
not write report files and exit non-zero on failure. Verify the same
user-visible results as a browser run. Do not treat a passing unit test or a
direct API call as proof of a native screen, OS permission prompt or platform
integration. If the runner, device or fixture is unavailable, mark the
affected criteria `blocked` with the exact setup error.

## Portable QA tooling

`.opencode/skills/acceptance-qa/qa.ts` is self-contained: Node 22 built-in
TypeScript stripping, no dependencies, no imports outside its directory. The QA
agent does not need it to produce a report; the lead runs `extract`, `validate`
and `gate` and persists the result.

## Credentials and evidence

Use only synthetic accounts and fixtures supplied for the run. Never read
`.env` files, print tokens or reuse real personal data. Evidence may quote a
test account name, URL, command, visible text, status code or DOM state; it
must not contain secrets.

Keep evidence in text. Browser snapshots and screenshots are returned inline
and are supplemental; do not write them to disk. The report must stand alone
after the session ends.
