# Soroban Escrow Fixture

Minimal Soroban smart contract repository used to verify `waveforge-action` end-to-end across all repository checks (`R1`–`R10`), including Soroban crate/CI detection (`R7`) and live Stellar Testnet contract verification (`R8`).

## Quickstart

1. Install the Rust `wasm32v1-none` target and Stellar CLI.
2. Run unit tests:
   ```bash
   cargo test
   ```
3. Build the Soroban contract Wasm artifact:
   ```bash
   stellar contract build
   ```

## Deployed Contracts (Stellar Testnet)

For live read-only Soroban RPC verification (`R8`), this fixture references the canonical Stellar Testnet native XLM Stellar Asset Contract (SAC):

- **Network**: Stellar Testnet (`https://soroban-testnet.stellar.org`)
- **Contract ID**: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
