# Changelog

All notable changes to this project will be documented in this file.

## [0.3.0] - 2026-12-02

### Added
- Multi-issue linting in `pull_request` mode (`src/pr-mode.ts`): fetches and lints every unique closing issue reference (`Closes #N`, `Fixes #N`, `Resolves #N`), writes the combined report to `GITHUB_STEP_SUMMARY`, and enforces thresholds against the lowest linked-issue score (#10).
- Scheduled weekly live Stellar Testnet verification workflow (`.github/workflows/testnet-e2e.yml`) running `WAVEFORGE_LIVE_TESTNET=1 pnpm test` and the Soroban fixture against `https://soroban-testnet.stellar.org` (#11).
- `fail-on-warn` boolean input (`action.yml`, `src/inputs.ts`, `src/repo-mode.ts`) for strict repository readiness enforcement (#12).
- `label-below-score` string input (`action.yml`, `src/inputs.ts`, `src/issue-mode.ts`) to automatically apply a triage label when an issue scores below `min-score` and remove it once the score improves (#5).
- Rendered SVG previews of the sticky issue comment (`docs/assets/issue-comment.svg`) and repository job summary (`docs/assets/job-summary.svg`) embedded in `README.md` (#3).
- GitHub Marketplace listing readiness checklist (`docs/MARKETPLACE-CHECKLIST.md`) linked from `CONTRIBUTING.md`, with automated branding and README asset checks in `src/action.test.ts` (#2).

## [0.2.0] - 2026-11-29

### Added
- `pull_request` execution mode (`src/pr-mode.ts`): extracts closing issue references (`Closes #N`, `Fixes #N`, `Resolves #N`) from PR descriptions, fetches the linked issue via Octokit, lints it with `waveforge-stellar`, and writes the report to `GITHUB_STEP_SUMMARY` and outputs.
- `dry-run` input (`action.yml`, `src/inputs.ts`, `src/issue-mode.ts`) to preview rendered issue comments without calling the GitHub API.
- Automatic skipping of closed issues and `Bot`-authored issues in `issue` mode to avoid unnecessary API calls and comment noise.
- File-backed Soroban RPC ledger cache (`createCachedRpcClient` in `src/repo-mode.ts`) storing `getLedgerEntries` responses under `RUNNER_TEMP` across workflow steps.
- Realistic Soroban repository fixture (`examples/fixtures/soroban-repo/`) with a `soroban-sdk` contract crate, Soroban CI workflow (`cargo test`, `clippy`, `stellar contract build`), and live Stellar Testnet native XLM SAC ID (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) verified end-to-end by `R7` and `R8`.
- End-to-end HTTP integration test suite (`src/github-api-integration.test.ts`) spawning `dist/index.js` against an ephemeral local GitHub REST API server (`GITHUB_API_URL`) covering comment creation, sticky `PATCH` updates, page-2 pagination, 403 error handling, secret masking, and `pull_request` mode.
- Opt-in live Stellar Testnet integration test (`WAVEFORGE_LIVE_TESTNET=1`) and deterministic fuzz tests for `parseFileLine`, `readInputs`, and `extractLinkedIssueNumbers`.
- Architecture diagram, 5-minute local demo guide, and Known Limitations section in `README.md`.

### Fixed
- Added top-level error handling in `src/index.ts` and actionable GitHub API 403/404 error diagnostics in `src/issue-mode.ts` and `src/pr-mode.ts` to prevent unhandled promise rejections.
- Validated `rpc-url` as an `http://` or `https://` URL and allowed `network: mainnet` with `offline: true` without requiring `rpc-url`.
- Fixed `parseFileLine` in `src/repo-mode.ts` to reject line `0`, URLs, and ambiguous multi-colon suffixes while supporting Windows drive paths.
- Upgraded `scripts/local-run.mjs` to use a temporary `GITHUB_OUTPUT` file (eliminating deprecated `::set-output` warnings), parse workflow annotations, and support `--json` output.

## [0.1.0] - 2026-10-31

### Added
- `issue` mode (`runIssueMode`): lints GitHub issue descriptions using `waveforge-stellar` (`runIssueLint`), maintains a single sticky comment identified by `<!-- waveforge -->` with pagination, and emits `score`, `suggested-complexity`, and `report-json` outputs.
- `repo` mode (`runRepoMode`): executes repository readiness checks (`runRepoChecks`) on `GITHUB_WORKSPACE`, writes a Markdown report to `GITHUB_STEP_SUMMARY`, emits `file:line` GitHub error/warning annotations, and sets `score` and `report-json` outputs.
- Input parsing and validation (`readInputs`) for `mode`, `min-score`, `network`, `rpc-url`, `offline`, `comment`, `fail-on-low-score`, and `github-token` (masked with `core.setSecret`).
- Local execution harness (`scripts/local-run.mjs`) and realistic webhook payload fixture (`examples/events/issue-opened.json`).
- Copy-paste example workflows (`examples/issue-lint.yml`, `examples/repo-check.yml`), CI workflow (`.github/workflows/ci.yml`), and self-test workflow (`.github/workflows/self-test.yml`).
