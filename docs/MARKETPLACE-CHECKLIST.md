# GitHub Marketplace Listing Readiness Checklist

Complete every check below before publishing a release of `waveforge-action` to the GitHub Marketplace.

## 1. `action.yml` Metadata
- [ ] `name` is unique on GitHub Marketplace (`WaveForge`) and does not conflict with an existing action or GitHub username.
- [ ] `description` is clear, concise, and under 125 characters.
- [ ] `branding.icon` and `branding.color` are valid GitHub Actions Marketplace values (`icon: "check-circle"`, `color: "blue"`).
- [ ] `runs.using` targets a supported Node.js runtime (`node20`) and `runs.main` points to `dist/index.js`.
- [ ] Every input and output in `action.yml` has a clear `description` and accurate `default`.

## 2. Compiled Bundle & Verification
- [ ] `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` all pass cleanly.
- [ ] `git diff --exit-code -- dist/` exits `0` (committed `dist/index.js` matches `src/`).
- [ ] `WAVEFORGE_LIVE_TESTNET=1 pnpm test` passes against Stellar Testnet (`https://soroban-testnet.stellar.org`).

## 3. Documentation & Security
- [ ] `README.md` documents every input, output, least-privilege permission per mode, 5-minute local demo, architecture overview, and Known Limitations.
- [ ] `LICENSE` (Apache-2.0), `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md` are present and up to date.
- [ ] No secrets, `.env` files, or private keys exist in tracked files or git history.

## 4. Versioning & Release Tags
- [ ] `package.json` version and `CHANGELOG.md` entry match the target semantic release tag (e.g., `v0.3.0`).
- [ ] Create and push the annotated semantic version tag (`git tag -a vX.Y.Z -m "Release vX.Y.Z" && git push origin vX.Y.Z`).
- [ ] Update the floating major tag (`v1`) after verifying CI on `main` (`git tag -f v1 vX.Y.Z && git push origin v1 --force`).
- [ ] Publish the GitHub Release with release notes and check **"Publish this Action to the GitHub Marketplace"** in the release form.
