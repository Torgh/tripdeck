## Summary

<!-- What changes for the user, and why. -->

## Checklist

- [ ] `bun run check` passes locally (typecheck, lint, tests with coverage, build)
- [ ] `bun run test:e2e` passes, when the interface changed
- [ ] New behaviour has tests; bug fixes have a test that failed before the fix
- [ ] Storage, sync or OAuth changes: tested against a temporary `TRIPDECK_HOME`, never real trips or the real OneDrive folder
- [ ] [Wiki](https://github.com/Torgh/tripdeck/wiki) / README / `.env.example` updated for new features or settings
- [ ] UI changes: checked in the browser (screenshot attached if it looks different)
