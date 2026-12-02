# Progress log

## 2026-10-16 · Step 00
- **What was built**: Initialized repository rules and tracking files: `AGENTS.md`, `docs/DECISIONS.md`, `docs/UPSTREAM-REQUESTS.md`, `VERSIONS.md`, and `docs/PROGRESS.md`.
- **Commands run with results**:
  - `git remote -v`: Confirmed origin points to `https://github.com/Soroban-Clear-Sign-Kit/waveforge-action.git` (success)
  - `git branch --show-current`: Confirmed current branch is `main` (success)
- **Open issues**: None

## 2026-10-29 · Step 01
- **What was built**: Downloaded upstream API contract from `Soroban-Clear-Sign-Kit/waveforge` to `upstream/waveforge-API.md` with `Source:` header line. Verified that the API contract defines `runRepoChecks`, `runIssueLint`, `formatMarkdown`, `formatText`, and the `Report` type. Recorded package name and pinned version in `VERSIONS.md` and `docs/DECISIONS.md`.
- **Commands run with results**:
  - `npm view waveforge-stellar version`: returned `0.1.0` (success)
  - `curl.exe -s https://raw.githubusercontent.com/Soroban-Clear-Sign-Kit/waveforge/main/docs/API.md`: downloaded upstream documentation (success)
- **Open issues**: None

## 2026-10-29 · Step 02
- **What was built**: Scaffolded project with `package.json`, `tsconfig.json`, `tsup.config.ts`, `eslint.config.js`, `.gitignore`, `action.yml`, `src/index.ts`, and test `src/action.test.ts`. Built bundled distribution `dist/index.js` in ESM format with `createRequire` banner. Recorded pinned versions and decisions.
- **Commands run with results**:
  - `pnpm install`: dependencies resolved and installed cleanly (success)
  - `pnpm build`: built standalone ESM bundle `dist/index.js` (success)
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed 4/4 tests verifying action.yml (success)
  - `node dist/index.js`: executed bundle and logged "waveforge-action ready" (success)
- **Open issues**: None

## 2026-10-29 · Step 03
- **What was built**: Configured GitHub Actions CI workflow in `.github/workflows/ci.yml` running on pull_request and push to main with checkout, pnpm setup, node 20 with pnpm cache, frozen-lockfile install, lint, typecheck, test, build, and dist diff check. Added tests in `src/action.test.ts` to parse and validate `ci.yml`. Recorded action versions in `VERSIONS.md`.
- **Commands run with results**:
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all tests including ci.yml YAML validation (success)
  - `pnpm build`: rebuilt dist/index.js (success)
  - `git diff --exit-code -- dist/`: verified dist is clean and up to date (success)
- **Open issues**: None

## 2026-10-29 · Step 04
- **What was built**: Added Apache-2.0 `LICENSE` (Copyright 2026 John Imeobong Abasiediedu) and updated `package.json` license field. Created `SECURITY.md`, `CONTRIBUTING.md` with all required sections (Action summary, Setup, Testing, Scope, Branching, Stellar Wave details, Action rules restated), and `README.md` stub. Added GitHub issue forms in `.github/ISSUE_TEMPLATE/` (`bug.yml`, `feature.yml`, `spike.yml`, `config.yml`) and `.github/pull_request_template.md`. Added tests in `src/action.test.ts` verifying all YAML files parse and conform to schemas.
- **Commands run with results**:
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all 12 tests across action, workflow, and issue templates (success)
  - `pnpm build`: rebuilt dist/index.js (success)
  - `git diff --exit-code -- dist/`: verified dist bundle unchanged (success)
- **Open issues**: None

## 2026-10-29 · Step 05
- **What was built**: Configured `action.yml` with inputs (`mode`, `min-score`, `network`, `rpc-url`, `offline`, `comment`, `fail-on-low-score`, `github-token`) and outputs (`score`, `suggested-complexity`, `report-json`). Implemented `src/inputs.ts` with `readInputs()` using `@actions/core` `getInput` and `getBooleanInput`, validating `min-score` (0..100), `mode` enum, and `network`/`rpc-url` requirements. Updated `src/index.ts` to read inputs and route to stubs for `runIssueMode` and `runRepoMode`. Added unit tests in `src/inputs.test.ts` mocking `@actions/core` to verify defaults and each validation error, and extended `src/action.test.ts` to test `action.yml` inputs and outputs. Rebuilt bundle `dist/index.js`.
- **Commands run with results**:
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all 24 tests (success)
  - `pnpm build`: rebuilt dist/index.js bundle (success)
  - `node dist/index.js`: executed bundle cleanly (success)
- **Open issues**: None

## 2026-10-29 · Step 06
- **What was built**: Implemented `src/issue-mode.ts` (`runIssueMode`) accepting dependency injection (`deps = { core, context, octokit }`). Validates issue payload presence; executes `runIssueLint` from `waveforge-stellar`; manages sticky issue comments using `<!-- waveforge -->` marker, `formatMarkdown(report)`, suggested complexity, and waveforge version footer with pagination; sets action outputs (`score`, `suggested-complexity`, `report-json`); and enforces `fail-on-low-score` threshold check. Updated `src/index.ts` to call `runIssueMode`. Added comprehensive unit tests in `src/issue-mode.test.ts` with mocked Octokit covering creation, update (no duplicate), page 2 pagination, outputs, failure rule, and verified secret token never appears in logs. Rebuilt `dist/index.js`.
- **Commands run with results**:
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all 32 tests (success)
  - `pnpm build`: rebuilt dist/index.js bundle (success)
- **Open issues**: None

## 2026-10-29 · Step 07
- **What was built**: Implemented `src/repo-mode.ts` (`runRepoMode`) resolving workspace root via `process.env.GITHUB_WORKSPACE` (with clear error when missing) and executing `runRepoChecks` from `waveforge-stellar`. Writes formatted job summary to `core.summary`. Emits GitHub annotations (`core.error` or `core.warning`) with parsed `file:line` locations for failure and warning results. Sets `score` and `report-json` outputs, and enforces failure if any check fails or if score is below `min-score` when `fail-on-low-score` is active. Updated `src/index.ts` to route repo mode. Added tests in `src/repo-mode.test.ts` covering missing workspace handling, job summary generation, offline check pass-through, annotation parsing, and failure thresholds. Rebuilt `dist/index.js`.
- **Commands run with results**:
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all 41 tests (success)
  - `pnpm build`: rebuilt dist/index.js bundle (success)
- **Open issues**: None

## 2026-10-31 · Step 08
- **What was built**: Created `examples/events/issue-opened.json` with a realistic GitHub `issues` (`opened`) webhook payload for a Soroban escrow threshold issue. Implemented `scripts/local-run.mjs` (plain Node, zero new dependencies) mapping CLI flags to `INPUT_*` environment variables, setting `GITHUB_WORKSPACE`, `GITHUB_EVENT_PATH`, and a temporary `GITHUB_STEP_SUMMARY` file, forcing `INPUT_COMMENT=false` in issue mode so no API call is made, running `node dist/index.js`, and printing the summary file at the end. Added `scripts/local-run.mjs` to `eslint.config.js` `allowDefaultProject` for strict linting and added integration tests in `src/local-run.test.ts`. Logged CLI argument mapping decision in `docs/DECISIONS.md`.
- **Commands run with results**:
  - `node scripts/local-run.mjs --mode repo --offline true .`: ran repo checks offline (score 94%, R8 skipped) and printed `GITHUB_STEP_SUMMARY` (success)
  - `node scripts/local-run.mjs --mode issue examples/events/issue-opened.json`: ran issue lint with `INPUT_COMMENT=false` (score 100%, suggested complexity High) and printed summary status (success)
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all 46 tests across 5 test files (success)
  - `pnpm build`: rebuilt dist/index.js cleanly with zero diff (success)
- **Open issues**: None

## 2026-10-31 · Step 09
- **What was built**: Added `.github/workflows/self-test.yml` triggering on `pull_request` and `workflow_dispatch` (`uses: ./` with `mode: repo`, `offline: "true"`, `permissions: contents: read`). Created copy-paste example workflows `examples/issue-lint.yml` (`permissions: issues: write`, `uses: Soroban-Clear-Sign-Kit/waveforge-action@v1`) and `examples/repo-check.yml` (`permissions: contents: read`, `uses: Soroban-Clear-Sign-Kit/waveforge-action@v1`) and added YAML validation tests in `src/action.test.ts`. Updated `README.md` with two-sentence overview, inline quickstart workflows, inputs and outputs tables, permissions per mode, sample issue comment and job summary outputs, link to `https://github.com/Soroban-Clear-Sign-Kit/waveforge`, and versioning guidance. Added `CHANGELOG.md` (`0.1.0`) and bumped `package.json` version to `0.1.0`.
- **Commands run with results**:
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all 50 tests across 5 test files including all YAML validations (success)
  - `pnpm build`: rebuilt dist/index.js cleanly with zero diff (success)
- **Open issues**: None

## 2026-10-31 · Step 10
- **What was built**: Created 9 seed issues in `docs/seed-issues/01.md` through `docs/seed-issues/09.md` (3 Trivial, 3 Medium, 3 High) and the index/command list in `docs/seed-issues.md`, all grounded in real repository findings and verified to score 100% under `runIssueLint`. Performed final repository audit across all 10 criteria, fixed a local `file://` URL in `SECURITY.md` to use a relative `README.md` link, and added automated seed-issue and audit verification tests in `src/action.test.ts`.
- **Commands run with results**:
  - `pnpm lint`: eslint passed with 0 errors (success)
  - `pnpm typecheck`: tsc --noEmit passed cleanly (success)
  - `pnpm test`: vitest passed all 54 tests across 5 test files (success)
  - `pnpm build`: rebuilt dist/index.js cleanly with zero diff (success)
- **Open issues**: None

## 2026-12-01 · v0.2.0 Wave Appeal Improvements
- **What was built**:
  - Added top-level error handling in `src/index.ts` and actionable GitHub API 403/404 diagnostics in `src/issue-mode.ts` and `src/pr-mode.ts`.
  - Validated `rpc-url` (`http:`/`https:`), allowed `network: mainnet` with `offline: true` without `rpc-url`, fixed `parseFileLine` (`line >= 1`, URL and multi-colon rejection, Windows drive paths), and added a version-sync test for `WAVEFORGE_VERSION`.
  - Added realistic Soroban fixture workspace (`examples/fixtures/soroban-repo/`) with `soroban-sdk` crate, Soroban CI workflow, and canonical Stellar Testnet native XLM SAC (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`).
  - Implemented file-backed Soroban RPC ledger cache (`createCachedRpcClient` in `src/repo-mode.ts`) under `RUNNER_TEMP`, plus opt-in live Stellar Testnet verification test (`WAVEFORGE_LIVE_TESTNET=1`).
  - Added bot and closed-issue skipping in `src/issue-mode.ts`, `dry-run` preview input in `action.yml`/`src/inputs.ts`/`src/issue-mode.ts`, and `pull_request` linked-issue linting mode in `src/pr-mode.ts`.
  - Upgraded `scripts/local-run.mjs` to use a temporary `GITHUB_OUTPUT` file, parse workflow annotations, and support `--json` output.
  - Added end-to-end HTTP integration test suite (`src/github-api-integration.test.ts`) against an ephemeral local GitHub REST API server and deterministic fuzz tests for `readInputs`, `parseFileLine`, and `extractLinkedIssueNumbers`.
  - Updated `README.md` (5-minute local demo, architecture diagram, Known Limitations, updated inputs/permissions), `CONTRIBUTING.md`, `CHANGELOG.md` (`0.2.0`), and `package.json` (`0.2.0`); rebuilt `dist/index.js`.
- **Commands run with results**:
  - `.\node_modules\.bin\tsup.cmd`: rebuilt `dist/index.js` (3.18 MB) (success)
  - `.\node_modules\.bin\eslint.cmd .`: 0 errors (success)
  - `.\node_modules\.bin\tsc.cmd --noEmit`: 0 errors (success)
  - `.\node_modules\.bin\vitest.cmd run`: 7 test files passed, 81 passed, 1 skipped (opt-in live Testnet) (success)
  - `WAVEFORGE_LIVE_TESTNET=1 .\node_modules\.bin\vitest.cmd run src/repo-mode.test.ts`: 14/14 passed including live Stellar Testnet `R7` + `R8` on-chain RPC check (1436ms) (success)
- **Open issues**: None (commits, release tags `v0.2.0`/`v1`, and GitHub issue triage awaiting user approval per `AGENTS.md` rule 9).

## 2026-12-02 · v0.3.0 Feature Completion (#2, #3, #5, #10, #11, #12)
- **What was built**:
  - Multi-issue linting in `pull_request` mode (`src/pr-mode.ts`, #10): fetches and lints all unique closing issue references (`Closes #N`, `Fixes #N`, `Resolves #N`), combines Markdown reports in `GITHUB_STEP_SUMMARY`, and enforces thresholds against the lowest linked-issue score.
  - Scheduled weekly live Stellar Testnet verification workflow (`.github/workflows/testnet-e2e.yml`, #11) with least-privilege `contents: read` permissions and YAML validation tests in `src/action.test.ts`.
  - Optional strict `fail-on-warn` input (`action.yml`, `src/inputs.ts`, `src/repo-mode.ts`, #12) and `label-below-score` automatic triage labeling (`action.yml`, `src/inputs.ts`, `src/issue-mode.ts`, #5) with 404-safe label removal.
  - Rendered SVG previews (`docs/assets/issue-comment.svg`, `docs/assets/job-summary.svg`) embedded in `README.md` with existence verification tests (#3).
  - GitHub Marketplace listing readiness checklist (`docs/MARKETPLACE-CHECKLIST.md`) linked from `CONTRIBUTING.md`, plus `action.yml` branding assertions in `src/action.test.ts` (#2).
  - Updated `README.md`, `CONTRIBUTING.md`, `CHANGELOG.md` (`0.3.0`), and `package.json` (`0.3.0`); rebuilt `dist/index.js`.
- **Commands run with results**:
  - `.\node_modules\.bin\tsup.cmd`: rebuilt `dist/index.js` (3.18 MB) (success)
  - `.\node_modules\.bin\eslint.cmd .`: 0 errors (success)
  - `.\node_modules\.bin\tsc.cmd --noEmit`: 0 errors (success)
  - `.\node_modules\.bin\vitest.cmd run`: 7 test files passed, 87 passed, 1 skipped (opt-in live Testnet) (success)
- **Open issues**: None (awaiting user "Commit and push" confirmation per `AGENTS.md` rule 9).
