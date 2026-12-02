# Alibaba Open Code Review — delegate skill

- Repository: `https://github.com/alibaba/open-code-review`
- Path: `skills/open-code-review-delegate/`
- Pin: `398f4349cfa8be58c25c0a988ad5db1def5bd528` (2026-11-22)
- Licence: Apache-2.0, copyright 2026 alibaba/open-code-review Contributors.
  The bundled `LICENSE` is the repository licence at the pin.
- Copied unchanged: `SKILL.md`
- Added: `LICENSE`, this summary

## External CLI

The skill drives the `ocr` CLI but does not call a model itself. Pin the CLI
separately; the version verified in this repository is
`@alibaba-group/open-code-review@1.14.4`.

Install it once, at image-build or workstation setup time:

```sh
npm install -g @alibaba-group/open-code-review@1.14.4
export OCR_NO_UPDATE=1
ocr --version
```

The npm launcher starts a background update check unless `OCR_NO_UPDATE=1` is
set. Set it for every run, or invoke the platform native binary directly.
Never install or update the CLI during a review.

## Read-only delegate recipe

1. Confirm `ocr --version` reports the pinned version.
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
writes no files. The recipe was verified on linux/amd64 against the pinned
version; re-verify the native binary and offline behaviour on another platform
before relying on it.
