# Contributing

Thank you for helping! Bug reports, translations and small fixes are all welcome.

- **A bug or an idea:** [open an issue](https://github.com/Torgh/tripdeck/issues/new/choose).
- **A vulnerability:** report it privately, see [SECURITY.md](SECURITY.md).
- **A small fix:** send a pull request right away.
- **A new feature or a bigger change:** open an issue first, so you don't build something that won't be merged.

## Setting up

You need [Bun](https://bun.sh) and Node.js 24.

```bash
bun install
TRIPDECK_HOME=/tmp/tripdeck-dev bun run dev     # http://localhost:3000
```

`TRIPDECK_HOME` keeps your test trips and settings apart from your real ones. In PowerShell, set it first
with `$env:TRIPDECK_HOME = "$env:TEMP\tripdeck-dev"`. No API keys are needed.

[Development](https://github.com/Torgh/tripdeck/wiki/Development) in the wiki has the map of the code.

## Before you open a pull request

```bash
bun run check                        # types, lint, unit tests with coverage, both builds
bunx playwright install chromium     # once
bun run test:e2e                     # both apps in a browser
```

- Keep it to one topic, and say what changes for the user.
- New behaviour needs a test. A bug fix needs one that failed before the fix.
- Every text in the interface exists in English, Polish and Spanish (`lib/i18n`); the type check fails when one is missing. Say so if a translation needs a native speaker.
- Ask before adding a dependency.
- Never commit keys, tokens or real trips, also not in screenshots.
- Code written with AI is fine, if you have read it, understand it and tested it.

Checks on pull requests from outside start after the maintainer approves them, and only the maintainer merges.

## License

By contributing you agree that your work is published under the project's license,
[AGPL-3.0-or-later](LICENSE).
