# modern-web-guidance

- Repository: <https://github.com/GoogleChrome/modern-web-guidance>
- Path: `skills/modern-web-guidance/SKILL.md`
- Pin: `9eb7c2884b645e85d6da1731fcaa96f5146f01a6`
- Licence: Apache-2.0. `LICENSE` is the unchanged repository licence at the pin.
- Local adaptation: pin all CLI commands to the published npm package
  `modern-web-guidance@1.0.3`, retain upstream `--skill-version
  2026_11_26-0b45137d` on search, and direct the tech lead and `tdd-green`
  to the bundled `.opencode/skills/modern-web-guidance/guide.mjs` launcher for focused offline
  search and paged retrieval with telemetry disabled. Other sessions can
  still use the pinned CLI.

The npm package supplies the guide corpus at runtime. The starter bundles the
launcher and the skill, licence and provenance note.
