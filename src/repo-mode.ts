import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as core from "@actions/core";
import {
  formatJson,
  formatMarkdown,
  runRepoChecks,
  type RepoOptions,
  type Report,
} from "waveforge-stellar";
import type { ActionInputs } from "./inputs.js";

export type RpcClientLike = NonNullable<RepoOptions["rpc"]>;
type LedgerEntriesResponse = Awaited<ReturnType<RpcClientLike["getLedgerEntries"]>>;
type LedgerEntryItem = LedgerEntriesResponse["entries"][number];

interface CachedLedgerEntry {
  keyXdr: string;
  liveUntilLedgerSeq?: number;
  lastModifiedLedgerSeq?: number;
  executableType?: "contractExecutableWasm" | "contractExecutableStellarAsset";
  wasmHashHex?: string;
}

interface CachedLedgerResponse {
  latestLedger: number;
  entries: CachedLedgerEntry[];
}

export interface RpcCacheOptions {
  network: string;
  rpcUrl?: string;
  cacheDir?: string;
}

function serializeLedgerEntry(entry: LedgerEntryItem): CachedLedgerEntry {
  const cached: CachedLedgerEntry = {
    keyXdr: entry.key.toXdr("base64"),
    liveUntilLedgerSeq: entry.liveUntilLedgerSeq,
    lastModifiedLedgerSeq: entry.lastModifiedLedgerSeq,
  };

  try {
    const valUnknown = entry.val as unknown as {
      value?: {
        val?: {
          type?: string;
          value?: {
            executable?: {
              type?: string;
              wasmHash?: { value?: Uint8Array };
            };
          };
        };
      };
    };
    const scv = valUnknown?.value?.val;
    if (scv?.type === "scvContractInstance") {
      const exec = scv.value?.executable;
      if (exec?.type === "contractExecutableWasm" && exec.wasmHash?.value) {
        cached.executableType = "contractExecutableWasm";
        cached.wasmHashHex = Buffer.from(exec.wasmHash.value).toString("hex");
      } else if (exec?.type === "contractExecutableStellarAsset") {
        cached.executableType = "contractExecutableStellarAsset";
      }
    }
  } catch {
    // Best-effort metadata extraction; fallback entry still proves existence
  }

  return cached;
}

function deserializeLedgerEntry(
  cached: CachedLedgerEntry,
  keyByXdr: Map<string, LedgerEntryItem["key"]>,
): LedgerEntryItem {
  const matchedKey =
    keyByXdr.get(cached.keyXdr) ??
    ({
      toXdr: () => cached.keyXdr,
    } as unknown as LedgerEntryItem["key"]);

  let valObj: unknown = {};
  if (cached.executableType === "contractExecutableWasm" && cached.wasmHashHex) {
    valObj = {
      value: {
        val: {
          type: "scvContractInstance",
          value: {
            executable: {
              type: "contractExecutableWasm",
              wasmHash: { value: Buffer.from(cached.wasmHashHex, "hex") },
            },
          },
        },
      },
    };
  } else if (cached.executableType === "contractExecutableStellarAsset") {
    valObj = {
      value: {
        val: {
          type: "scvContractInstance",
          value: {
            executable: {
              type: "contractExecutableStellarAsset",
            },
          },
        },
      },
    };
  }

  return {
    key: matchedKey,
    val: valObj as LedgerEntryItem["val"],
    liveUntilLedgerSeq: cached.liveUntilLedgerSeq,
    lastModifiedLedgerSeq: cached.lastModifiedLedgerSeq,
  };
}

export interface RpcRetryOptions {
  /** Maximum number of retry attempts after the initial call fails. Defaults to 2. */
  maxRetries?: number;
  /** Base backoff delay in milliseconds (multiplied by 2^attempt). Defaults to 250ms. */
  baseDelayMs?: number;
  /** Injectable sleep function for deterministic unit tests. */
  sleep?: (ms: number) => Promise<void>;
}

export const DEFAULT_RPC_MAX_RETRIES = 2;
export const DEFAULT_RPC_BASE_DELAY_MS = 250;

export function isTransientRpcError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    const msg = String(err ?? "").toLowerCase();
    return /(429|502|503|504|500|timeout|timed out|econnreset|etimedout|eai_again|enotfound|fetch failed|network|rate limit|temporarily unavailable)/i.test(
      msg,
    );
  }
  const rec = err as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  const status =
    typeof rec.status === "number"
      ? rec.status
      : typeof rec.statusCode === "number"
        ? rec.statusCode
        : undefined;
  if (status !== undefined) {
    if (status === 429 || (status >= 500 && status <= 599)) {
      return true;
    }
    if (status >= 400 && status < 500) {
      return false;
    }
  }
  const code = typeof rec.code === "string" ? rec.code.toUpperCase() : "";
  if (
    [
      "ECONNRESET",
      "ETIMEDOUT",
      "ECONNREFUSED",
      "EAI_AGAIN",
      "ENOTFOUND",
      "UND_ERR_CONNECT_TIMEOUT",
      "UND_ERR_HEADERS_TIMEOUT",
      "UND_ERR_SOCKET",
    ].includes(code)
  ) {
    return true;
  }
  const msg = typeof rec.message === "string" ? rec.message : "";
  if (/(invalid.?argument|bad request|malformed|400|401|403|404|422)/i.test(msg)) {
    return false;
  }
  if (
    /(429|500|502|503|504|timeout|timed out|econnreset|etimedout|eai_again|enotfound|fetch failed|network|rate limit|too many requests|service unavailable|bad gateway|gateway timeout)/i.test(
      msg,
    )
  ) {
    return true;
  }
  if (rec.cause && rec.cause !== err) {
    return isTransientRpcError(rec.cause);
  }
  return false;
}

export function createRetryingRpcClient(
  inner: RpcClientLike,
  options: RpcRetryOptions = {},
): RpcClientLike {
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_RPC_MAX_RETRIES);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_RPC_BASE_DELAY_MS);
  const sleepFn =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  return {
    async getLedgerEntries(...keys) {
      let attempt = 0;
      while (true) {
        try {
          return await inner.getLedgerEntries(...keys);
        } catch (err) {
          if (attempt >= maxRetries || !isTransientRpcError(err)) {
            throw err;
          }
          const delayMs = baseDelayMs * Math.pow(2, attempt);
          attempt += 1;
          await sleepFn(delayMs);
        }
      }
    },
  };
}

export function createCachedRpcClient(
  inner: RpcClientLike,
  options: RpcCacheOptions,
): RpcClientLike {
  const baseDir = options.cacheDir ?? process.env.RUNNER_TEMP;
  if (!baseDir) {
    return inner;
  }

  const cacheFolder = join(baseDir, "waveforge-rpc-cache");

  return {
    async getLedgerEntries(...keys) {
      const keyByXdr = new Map<string, LedgerEntryItem["key"]>();
      const keyXdrs: string[] = [];
      for (const key of keys) {
        const xdrStr = key.toXdr("base64");
        keyXdrs.push(xdrStr);
        keyByXdr.set(xdrStr, key);
      }

      const hash = createHash("sha256")
        .update(
          JSON.stringify({
            network: options.network,
            rpcUrl: options.rpcUrl ?? "",
            keys: keyXdrs,
          }),
        )
        .digest("hex");
      const cacheFile = join(cacheFolder, `${hash}.json`);

      if (existsSync(cacheFile)) {
        try {
          const parsed = JSON.parse(
            readFileSync(cacheFile, "utf8"),
          ) as CachedLedgerResponse;
          if (
            typeof parsed.latestLedger === "number" &&
            Array.isArray(parsed.entries)
          ) {
            return {
              latestLedger: parsed.latestLedger,
              entries: parsed.entries.map((entry) =>
                deserializeLedgerEntry(entry, keyByXdr),
              ),
            };
          }
        } catch {
          // Ignore corrupt cache file and fall through to live RPC call
        }
      }

      const response = await inner.getLedgerEntries(...keys);

      try {
        mkdirSync(cacheFolder, { recursive: true });
        const payload: CachedLedgerResponse = {
          latestLedger: response.latestLedger,
          entries: (response.entries ?? []).map(serializeLedgerEntry),
        };
        writeFileSync(cacheFile, JSON.stringify(payload), "utf8");
      } catch {
        // Caching is best-effort and must never fail repo checks
      }

      return response;
    },
  };
}

export interface RepoModeDeps {
  core?: typeof core;
  workspaceRoot?: string;
  runRepoChecks?: typeof runRepoChecks;
  rpc?: RpcClientLike;
  cacheDir?: string;
}

export function parseFileLine(evidenceStr: string): { file: string; line: number } | null {
  const trimmed = evidenceStr.trim();
  if (!trimmed || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return null;
  }
  const match = /^(.+?):(\d+)(?::(\d+))?$/.exec(trimmed);
  if (match && match[1] && match[2]) {
    const file = match[1].trim();
    if (!file || /:\d+$/.test(file)) {
      return null;
    }
    const lineNum = Number.parseInt(match[2], 10);
    if (Number.isSafeInteger(lineNum) && lineNum >= 1) {
      return {
        file,
        line: lineNum,
      };
    }
  }
  return null;
}

export async function runRepoMode(
  inputs: ActionInputs,
  deps?: RepoModeDeps,
): Promise<Report | undefined> {
  const actualCore = deps?.core ?? core;
  const root = deps?.workspaceRoot ?? process.env.GITHUB_WORKSPACE;

  if (!root) {
    actualCore.setFailed(
      "GITHUB_WORKSPACE environment variable is missing. Repository checks require a checked-out workspace.",
    );
    return undefined;
  }

  const checkFn = deps?.runRepoChecks ?? runRepoChecks;
  const cachedRpc = deps?.rpc
    ? createCachedRpcClient(createRetryingRpcClient(deps.rpc), {
        network: inputs.network,
        rpcUrl: inputs.rpcUrl,
        cacheDir: deps.cacheDir,
      })
    : undefined;

  const report = await checkFn(root, {
    network: inputs.network,
    rpcUrl: inputs.rpcUrl,
    offline: inputs.offline,
    ...(cachedRpc ? { rpc: cachedRpc } : {}),
  });

  // Write job summary
  await actualCore.summary.addRaw(formatMarkdown(report), true).write();

  // Emit file:line annotations for fail and warn results
  for (const result of report.results) {
    if (result.status === "fail" || result.status === "warn") {
      if (result.evidence && result.evidence.length > 0) {
        for (const ev of result.evidence) {
          const parsed = parseFileLine(ev);
          if (parsed) {
            const annotation = {
              file: parsed.file,
              startLine: parsed.line,
              title: `${result.id}: ${result.title}`,
            };
            if (result.status === "fail") {
              actualCore.error(result.message, annotation);
            } else {
              actualCore.warning(result.message, annotation);
            }
          }
        }
      }
    }
  }

  // Set outputs
  actualCore.setOutput("score", String(report.score));
  actualCore.setOutput("report-json", formatJson(report));

  // Failure rules
  const hasFail = report.results.some((r) => r.status === "fail");
  const hasWarn = report.results.some((r) => r.status === "warn");
  if (hasFail) {
    actualCore.setFailed("One or more repository checks failed.");
  } else if (inputs.failOnWarn && hasWarn) {
    actualCore.setFailed(
      "One or more repository checks returned a warning (fail-on-warn enabled).",
    );
  } else if (inputs.failOnLowScore && report.score < inputs.minScore) {
    actualCore.setFailed(
      `Repository readiness score ${report.score} is below the minimum threshold ${inputs.minScore}.`,
    );
  }

  return report;
}
