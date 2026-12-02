# Findings contract

Every code reviewer (general and security) ends its session with one
`findings.json` object. The tech lead routes on it, so the format is strict.
Reviewers are read-only: they never write the file themselves. The object is the
**last fenced `json` block** in the reviewer's final message; the tech lead
checks it against this contract.

## Shape

```json
{
  "reviewer": "security",
  "verdict": "fail",
  "findings": [
    {
      "id": "F1",
      "severity": "high",
      "where": "src/app.ts:42",
      "rule": "AC3: unknown alias returns 404",
      "why": "An alias with a trailing slash returns 500 instead of 404.",
      "fix": "Normalise the alias before lookup in resolveAlias().",
      "suggested_test": "GET /abc/ for an unknown alias returns 404"
    }
  ]
}
```

| Field | Type | Rule |
|---|---|---|
| `reviewer` | string | Non-empty. The reviewer's role, not the skill or model name. |
| `verdict` | `"pass"` or `"fail"` | `fail` if and only if at least one finding is `blocker` or `high`. |
| `findings` | array | At most 5 entries, most severe first. Empty array is a valid pass. |
| `id` | string | Non-empty, unique within the object. |
| `severity` | `blocker`, `high`, `medium`, `low` | See below. |
| `where` | string | `file:line`, `file:start-end`, or a behaviour when there is no single location. |
| `rule` | string | What is broken: an acceptance criterion, a design rule, or a named standard (e.g. "OWASP A05:2025 Injection"). |
| `why` | string | The concrete failure: the input or situation and what goes wrong. |
| `fix` | string | The smallest change that resolves it. |
| `suggested_test` | string or `null` | A failing test that would prove the fix, in one sentence. `null` when the issue cannot be shown by a test (structure, naming, a fix that is code-only). |

No other fields are allowed, at either level.

## Severity

| Severity | Meaning | Tech lead action |
|---|---|---|
| `blocker` | An acceptance criterion is not met, data can be lost or corrupted, the normal path crashes, or there is an exploitable security hole. | Must fix. |
| `high` | Wrong behaviour on a realistic input or edge case, a security weakness, a break of a design rule other tickets rely on, or a `No new code comments` violation on a ticket that explicitly requires comment-free code. | Must fix. |
| `medium` | A maintainability or design problem that will cost later, with no wrong behaviour today. | Logged in the review result, not routed. |
| `low` | Style or a nit. | Logged, not routed. |

## Routing (tech lead)

Only `blocker` and `high` findings are routed. The route table, the
`suggested_test` handling and the `No new code comments` cleanup rule are in
[the tech lead routing reference](rounds.md).

## Invalid output

If the output does not match this contract, the reviewer gets one repair
message listing the errors. If the second attempt is still invalid, follow
[rounds.md](rounds.md): the tech lead returns `retryable`. Do not loop.

## Read-only enforcement

Reviewers run as the `reviewer` agent (`.opencode/agents/reviewer.md`), whose
permissions are in its frontmatter: no edits, no web, no questions, no
subagents, and a shell allowlist of read-only inspection commands. The tech lead
records `git status --porcelain` before the review and confirms it is unchanged
afterwards; any change is a violation.
