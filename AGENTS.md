# Amelia bot: rules for agents

## Conventions

- Every text a user reads goes through `src/i18n`: add the key to `locales/en.ts`, `ru.ts` and
  `uk.ts` and to `src/types/i18n/TranslationSchema.ts`.
- This repository owns the database: change `prisma/schema.prisma` together with a migration in
  `prisma/migrations/` (see `docs/DATABASE.md`).
- `hitomihiumi/amelia-dashboard` mirrors the schema and several types (`src/types/helpers/` here,
  `src/lib/db/types/` there). A change to either needs a matching pull request there.
- The dashboard's UI rules live in its own `AGENTS.md`.

## Verify

`npx prisma generate && npx tsc --noEmit && npm run test:unit`

Install with `npm install`, as the `Dockerfile` does: `package-lock.json` trails `package.json`, so
`npm ci` fails. Database tests run only with `AMELIA_TEST_DATABASE_URL` set to a migrated,
disposable database.

## Pull requests

Release notes are generated from merged pull requests when a `v*` tag is pushed
(`.github/workflows/ci-cd.yml`): the title is the line readers see, the label picks the section
(`.github/release.yml`).

- One task per pull request.
- Title: `type(scope): what changes`, in English, imperative, e.g.
  `feat(audit): show account age when a member joins`.
- Label: the same word as the type.

| Type and label | For | Release section |
| --- | --- | --- |
| `feat` | new behaviour | New Features |
| `fix` | a bug | Bug Fixes |
| `chore` | tooling, configuration, dependencies | Maintenance |
| `refactor` | same behaviour, different code | Maintenance |
| `docs` | documentation only | Documentation |

A change that breaks an existing setup also gets the `breaking` label. A pull request with a
migration says so in its description, with what has to be deployed first.
