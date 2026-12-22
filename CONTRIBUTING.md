# Contributing

REIN Cal is an independent fork of Cal.diy. Changes made here don't reach Cal.diy or Cal.com. For general improvements to Cal.diy, contribute [there](https://github.com/calcom/cal.diy).

## Before you start

- For anything larger than a small fix, open a draft pull request with your plan first.
- **Never copy code from Cal.com's commercial (`ee`) code.** Everything here must be your own work or compatible with the MIT license.
- Report security problems privately. See [SECURITY.md](SECURITY.md).

## Make a change

1. Set up the project with the [development guide](docs/development.md).
2. Create a branch from `main`.
3. Follow the rules in [`agents/rules`](agents/rules). The main ones:
   - Add tests for new behaviour.
   - Put UI texts in `packages/i18n/locales/en/common.json`.
   - Never return or log saved credentials.
   - Ask before adding a dependency or changing the database schema.
4. Run the [checks](docs/development.md#check-your-change).
5. Update the documentation if behaviour or settings change.

## Open a pull request

- Open it as a draft against `main`.
- Use a title like `feat: add team logos` or `fix: keep the old invite link`.
- Say what changed, why, and how you tested it. Add screenshots for UI changes, without real names or addresses.

Merging to `main` deploys the production site, so the maintainer merges.

By contributing, you agree that your work is released under the [MIT license](LICENSE).
