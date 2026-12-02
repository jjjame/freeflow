# Acceptance QA report

The report is the last fenced `json` block in the QA agent's final message, or
the whole message when it is only JSON. The lead extracts it with
`.opencode/skills/acceptance-qa/qa.ts extract`, validates it against the
manifest, and persists it. The QA agent never writes the file.

## Inputs

The manifest is a non-empty JSON array of unique, non-empty criterion ID
strings, for example `["AC1", "AC2"]`. It is the complete list. The report has
each ID exactly once and no other ID. IDs are trimmed for comparison. An empty
manifest is invalid, so a ticket with no criteria can never produce a vacuous
pass.

## Shape

```json
{
  "verdict": "fail",
  "criteria": [
    {
      "id": "AC1",
      "status": "pass",
      "evidence": "Signed in as the supplied admin and saw the submitted claim on /claims with merchant Harbor Rail and status Submitted.",
      "expected": null,
      "actual": null,
      "reproduction": []
    },
    {
      "id": "AC2",
      "status": "fail",
      "evidence": "On /claims the Harbor Rail row is plain text. No link or button opens the claim, so there is no normal way to reach the review page.",
      "expected": "Selecting the submitted claim opens its review page.",
      "actual": "The claims list renders the claim as plain text with no link or control to open it.",
      "reproduction": [
        "Sign in as the supplied admin.",
        "Open the claims list from the normal navigation.",
        "Try to open the submitted Harbor Rail claim from its row."
      ]
    },
    {
      "id": "AC3",
      "status": "blocked",
      "evidence": "The review page was never reached because AC2 has no normal entry point; the decision control could not be observed.",
      "expected": null,
      "actual": null,
      "reproduction": []
    }
  ]
}
```

## Fields

| Field | Type | Rule |
|---|---|---|
| `verdict` | `"pass"`, `"fail"` or `"blocked"` | Derived from the criteria, not chosen freely. |
| `criteria` | array | One object per manifest ID, exactly once. No unexpected IDs. Order does not matter; the validator normalises to manifest order. |
| `id` | string | A manifest ID. Non-empty; trimmed for comparison. |
| `status` | `"pass"`, `"fail"` or `"blocked"` | See the skill's classification table. |
| `evidence` | string | Non-empty for every status. What you did and what you observed, or exactly what blocked the normal path. |
| `expected` | string or `null` | A non-empty expected result for `fail`; `null` or optional context otherwise. |
| `actual` | string or `null` | A non-empty observed result for `fail`; `null` or optional context otherwise. |
| `reproduction` | string array | Required for every status, possibly empty. `fail` needs at least one non-empty step. No empty steps. |

No other fields are allowed, at either level. A missing key, an extra key, an
empty evidence string or an empty failure step invalidates the whole report.

## Status rules

- **`pass`**: the criterion was reached through the normal entry point and the
  expected result was observed.
- **`fail`**: the criterion was reached through the normal entry point and a
  different result was observed. The report states expected, actual and short
  reproduction steps.
- **`blocked`**: the criterion could not be reached through a normal entry
  point, including because an earlier failed step removed the only path, or
  because setup, the runner or the fixture was unavailable.

An observed missing link or control is the failure of the criterion that
requires it. Criteria behind it are `blocked` if they were never observed
through another normal entry point. An unobserved criterion is never `pass`.
A setup failure is not a product failure.

## Verdict

The verdict must equal the result of the criteria:

1. any `fail` criterion means `verdict` is `fail`;
2. otherwise any `blocked` criterion means `verdict` is `blocked`;
3. otherwise `verdict` is `pass`.

A report that claims `pass` while containing a `blocked` criterion is invalid,
not a pass. An empty manifest is invalid, so a report with no criteria is never
a vacuous pass.

## Extraction and repair

`.opencode/skills/acceptance-qa/qa.ts` reads the last fenced block whose info string is `json`. If
there is no such fence, it reads the whole message as JSON. It does not fall
back to an earlier JSON block after a broken final block.

Invalid output gets one repair message listing the validation errors. The QA
agent returns only the corrected object. A second invalid output is rejected;
the lead must not keep looping or accept an unvalidated report.

## Persistence

The lead or harness runs `extract` or `validate`, writes the validated JSON
where delivery keeps it, and uses `gate` for the pass/fail decision. The agent
never writes it.

## Commands

```sh
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts extract criteria.json response.txt
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts validate criteria.json report.json
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts gate criteria.json report.json
```

Use `-` as the response or report argument to read stdin. `extract` and
`validate` print the normalised report and exit 0 when the input is valid,
whatever the verdict. `gate` exits 0 only when the report is valid and every
criterion passes, 1 when it is valid with a fail or blocked criterion, and 2
when the manifest or report is malformed, including an empty manifest.
