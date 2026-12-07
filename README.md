# WaveForge Action

`waveforge-action` is a GitHub Action for Stellar and Soroban repositories that lints issue descriptions and evaluates repository readiness for the Stellar Wave program. In `issue` mode it lints the issue body and keeps a single sticky comment (`<!-- waveforge -->`) updated, and in `repo` mode it runs repository checks on the checked-out workspace and writes a formatted GitHub Actions job summary.

Powered by the [waveforge](https://github.com/Soroban-Clear-Sign-Kit/waveforge) library (`https://github.com/Soroban-Clear-Sign-Kit/waveforge`).

---

## Quickstart

### 1. Issue Linting (`.github/workflows/issue-lint.yml`)

See [`examples/issue-lint.yml`](examples/issue-lint.yml):

```yaml
name: WaveForge Issue Lint

on:
  issues:
    types: [opened, edited]

permissions:
  issues: write

jobs:
  issue-lint:
    name: Lint Issue with WaveForge
    runs-on: ubuntu-latest
    permissions:
      issues: write
    steps:
      - name: Lint issue body
        uses: Soroban-Clear-Sign-Kit/waveforge-action@v1
        with:
          mode: issue
          min-score: "70"
          comment: "true"
          fail-on-low-score: "false"
```

### 2. Repository Readiness Checks (`.github/workflows/repo-check.yml`)

See [`examples/repo-check.yml`](examples/repo-check.yml):

```yaml
name: WaveForge Repository Check

on:
  pull_request:
  push:
    branches:
      - main
  workflow_dispatch:

permissions:
  contents: read

jobs:
  repo-check:
    name: Run WaveForge Repository Checks
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Run WaveForge repository checks
        uses: Soroban-Clear-Sign-Kit/waveforge-action@v1
        with:
          mode: repo
          min-score: "70"
          network: testnet
          offline: "false"
          fail-on-low-score: "false"
```

---

### 3. Pull Request Linked-Issue Linting (`.github/workflows/pr-lint.yml`)

See [`examples/pr-lint.yml`](examples/pr-lint.yml):

```yaml
name: WaveForge Pull Request Lint

on:
  pull_request:
    types: [opened, edited, reopened]

permissions:
  issues: read

jobs:
  pr-lint:
    name: Lint Linked Issues with WaveForge
    runs-on: ubuntu-latest
    permissions:
      issues: read
    steps:
      - name: Lint linked issues
        uses: Soroban-Clear-Sign-Kit/waveforge-action@v1
        with:
          mode: pull_request
```

---

## Inputs

| Input | Description | Required | Default |
| :--- | :--- | :--- | :--- |
| `mode` | Execution mode (`'issue'`, `'repo'`, or `'pull_request'`) | `false` | `"issue"` |
| `min-score` | Minimum readiness score threshold (`0-100`) | `false` | `"70"` |
| `network` | Target Stellar network (`'testnet'` or `'mainnet'`) | `false` | `"testnet"` |
| `rpc-url` | Explicit Soroban RPC URL (required when targeting `mainnet` unless `offline: "true"`) | `false` | `""` |
| `offline` | Skip network RPC calls and mark network checks as skipped | `false` | `"false"` |
| `comment` | Whether to create or update diagnostic comment on the issue | `false` | `"true"` |
| `dry-run` | Preview comments and summaries without creating or updating GitHub comments | `false` | `"false"` |
| `fail-on-low-score` | Fail the workflow step if score is below `min-score` | `false` | `"false"` |
| `fail-on-warn` | Fail the workflow step if any repository check returns a warning | `false` | `"false"` |
| `label-below-score` | Optional issue label to apply when score is below `min-score` and remove when score meets `min-score` | `false` | `""` |
| `github-token` | GitHub token for GitHub API interactions | `false` | `"${{ github.token }}"` |

---

## Outputs

| Output | Description |
| :--- | :--- |
| `score` | Calculated readiness score (`0-100`) |
| `suggested-complexity` | Suggested complexity level for the issue (`Trivial`, `Medium`, or `High`; set in `issue` mode) |
| `report-json` | Full JSON formatted report |

---

## Permissions per Mode

WaveForge Action follows the principle of least privilege:

| Mode | Required Permission | Reason |
| :--- | :--- | :--- |
| `issue` | `issues: write` | Reads the issue payload and creates or updates a single sticky comment (`<!-- waveforge -->`) on the issue. Closed issues and `Bot`-authored issues are automatically skipped. |
| `repo` | `contents: read` | Allows `actions/checkout@v4` to check out repository files for inspection and writes the job summary. |
| `pull_request` | `issues: read` | Extracts all unique closing issue references (`Closes #N`, `Fixes #N`, `Resolves #N`) from the PR body, fetches and lints each linked issue, and writes the combined report to the job summary. |

---

## Try It Locally in Under 5 Minutes

You can run the compiled action bundle (`dist/index.js`) locally without creating a GitHub workflow or needing a GitHub token using [`scripts/local-run.mjs`](scripts/local-run.mjs):

```bash
git clone https://github.com/Soroban-Clear-Sign-Kit/waveforge-action.git
cd waveforge-action
pnpm install

# 1. Run repo checks on the included Soroban fixture (offline)
node scripts/local-run.mjs --mode repo --offline true examples/fixtures/soroban-repo

# 2. Run repo checks with live Stellar Testnet RPC verification (R7 + R8 on-chain)
node scripts/local-run.mjs --mode repo --network testnet --offline false examples/fixtures/soroban-repo

# 3. Preview issue linting on the sample webhook event (no GitHub API call)
node scripts/local-run.mjs --mode issue --dry-run true examples/events/issue-opened.json
```

**Expected output (command #2 — live Stellar Testnet):**
- `R7` (Soroban Contracts and CI) reports `PASS` for `examples/fixtures/soroban-repo/contracts/escrow/Cargo.toml` and its CI workflow.
- `R8` (On-Chain Contract Verification) queries `https://soroban-testnet.stellar.org` via `getLedgerEntries` and reports `PASS` for the canonical Stellar Testnet native XLM Stellar Asset Contract (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`).
- `--- GITHUB_OUTPUT ---` prints `score=100` and `report-json=...`, followed by the formatted Markdown table under `--- GITHUB_STEP_SUMMARY ---`.

You can also run the opt-in live Stellar Testnet integration test directly:

```bash
WAVEFORGE_LIVE_TESTNET=1 pnpm test
```

---

## Architecture Overview

```mermaid
flowchart LR
  Event["GitHub Event / Workspace"] --> Entry["dist/index.js (src/index.ts)"]
  Entry --> Inputs["readInputs() (src/inputs.ts)"]
  Inputs -->|mode: issue| Issue["runIssueMode()"]
  Inputs -->|mode: repo| Repo["runRepoMode()"]
  Inputs -->|mode: pull_request| PR["runPullRequestMode()"]
  Issue --> Lib["waveforge-stellar (runIssueLint / runRepoChecks)"]
  Repo --> Cache["RUNNER_TEMP RPC Cache"] --> Lib
  PR --> Lib
  Lib -->|R8 live check| RPC["Stellar Soroban RPC (testnet / mainnet)"]
  Issue -->|sticky comment| GH["GitHub REST API (Octokit)"]
  PR -->|fetch linked issue| GH
  Repo -->|summary & annotations| GHA["GITHUB_STEP_SUMMARY / GITHUB_OUTPUT"]
```

- **Strict scope boundary**: `waveforge-action` owns GitHub Actions integration (`action.yml`, input validation, sticky comments, PR linked-issue resolution, job summaries, annotations, and RPC step caching). All readiness rules (`R1`–`R10`, `I1`–`I7`, `S1`–`S3`, `F1`) live upstream in [`waveforge-stellar`](https://github.com/Soroban-Clear-Sign-Kit/waveforge).

---

## Known Limitations

- **Fork pull requests and `GITHUB_TOKEN`**: On `pull_request` events from forks, GitHub provides a read-only `GITHUB_TOKEN`. `repo` mode (`contents: read`) and `pull_request` mode (`issues: read`) work on fork PRs; `issue` mode requires `issues: write` and should only trigger on `issues` events.
- **Read-only on-chain verification**: `R8` only performs read-only Soroban RPC `getLedgerEntries` lookups to confirm documented contract IDs exist and are not archived. It does not simulate transactions or audit contract security.
- **Heuristic readiness checks**: Passing WaveForge checks improves repository and issue quality, but does not guarantee acceptance or funding in the Stellar Wave program.

---

## Example Comment and Job Summary

### Issue Comment (`mode: issue`)

![Rendered WaveForge sticky GitHub issue comment](docs/assets/issue-comment.svg)

When an issue is opened or edited, `waveforge-action` maintains **one** comment per issue identified by the hidden `<!-- waveforge -->` marker:

```markdown
<!-- waveforge -->

## WaveForge Issue Report

- **Target**: `Add multi-signer threshold verification to escrow contract`
- **Score**: **100%**
- **Generated At**: 2026-10-31T14:59:01.624Z

| Status | ID | Title | Message | Fix |
| :--- | :--- | :--- | :--- | :--- |
| SKIP | F1 | UI Visual Verification | Not a UI/frontend issue (does not mention .tsx, UI, page, or component). | Ask for screenshots or screen recordings if UI changes are introduced. |

**Suggested Complexity:** High

---
*Evaluated by WaveForge (waveforge-stellar v0.1.0)*
```

### Job Summary (`mode: repo`)

![Rendered WaveForge GitHub Actions repository job summary](docs/assets/job-summary.svg)

When running repository checks, `waveforge-action` writes the Markdown report directly to `GITHUB_STEP_SUMMARY`:

```markdown
## WaveForge Repository Report

- **Target**: `waveforge-action`
- **Score**: **100%**
- **Generated At**: 2026-10-31T14:58:38.322Z

| Status | ID | Title | Message | Fix |
| :--- | :--- | :--- | :--- | :--- |
| SKIP | R7 | Soroban Contracts and CI | No Soroban crates found. | Add a Soroban contract crate with soroban-sdk in Cargo.toml if this repository contains smart contracts. |
| SKIP | R8 | On-Chain Contract Verification | No contract IDs found in README.md or docs/*.md. | Document deployed contract IDs in README.md or docs/ when deployed. |
```

---

## Versioning

Pin workflows to either the major version tag `@v1` or a full semantic version tag:

- **Major version tag (recommended)**:
  ```yaml
  uses: Soroban-Clear-Sign-Kit/waveforge-action@v1
  ```
- **Exact release tag**:
  ```yaml
  uses: Soroban-Clear-Sign-Kit/waveforge-action@v0.3.0
  ```

---

## License

Apache-2.0 — see [LICENSE](LICENSE).
