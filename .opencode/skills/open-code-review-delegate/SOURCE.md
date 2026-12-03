# Alibaba Open Code Review — delegate skill

- Repository: `https://github.com/alibaba/open-code-review`
- Path: `skills/open-code-review-delegate/`
- Pin: `398f4349cfa8be58c25c0a988ad5db1def5bd528` (2026-11-22)
- Licence: Apache-2.0, copyright 2026 alibaba/open-code-review Contributors.
  The bundled `LICENSE` is the repository licence at the pin.
- Copied with one local change: `SKILL.md` gains a Step 0 preflight that checks
  `ocr --version` and installs the latest CLI when missing. The upstream
  troubleshooting text already covered `command not found`, but it ran too late
  for a read-only reviewer.
- Added: `LICENSE`, this summary

## External CLI

The skill drives the `ocr` CLI but does not call a model itself. Keep the CLI on
the latest release; the version verified in this repository is
`@alibaba-group/open-code-review@1.14.8`.

Install it once, at image-build or workstation setup time:

```sh
npm install -g @alibaba-group/open-code-review@latest
export OCR_NO_UPDATE=1
ocr --version
```

The Step 0 preflight repeats the check and installs the latest release when the
CLI is missing. Provision before dispatching a read-only reviewer, which cannot
install. Verified on linux/amd64 against 1.14.8 with
`ocr delegate preview --format json` and `ocr delegate rule --format json <path>`
returning `schema_version: "1"`.

The npm launcher starts a background update check unless `OCR_NO_UPDATE=1` is
set. Set it for every run, or invoke the platform native binary directly. Install
only in Step 0, before the review starts; never install or update mid-review.

## Read-only delegate recipe

1. Confirm `ocr --version` succeeds and reports 1.9.0 or later.
2. Run `ocr delegate preview --format json --from <base> --to HEAD -B <ticket>`
   to get the reviewable files and the merge base.
3. Run `ocr delegate rule --format json --from <base> --to HEAD <path...>` for
   those paths.
4. Read each diff with `git --no-pager diff --no-ext-diff --no-textconv
   --no-color <merge_base>..HEAD -- <path>`. Do not use `--output`; the
   reviewer is read-only and must not create a diff file.
5. Review the selected files with the host model. Skip the skill's fix step.
6. Return only the findings contract from `../tech-lead/references/findings-contract.md`, at most
   five findings, most severe first.

Delegate mode is LLM-free on the OCR side: it needs no API key, model or
network after installation. It reads the repository and embedded rules, and
writes no files. The recipe was verified on linux/amd64 against 1.14.8; re-verify
the native binary and offline behaviour on another platform before relying on
it.
