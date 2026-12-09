import { describe, it, expect, vi, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type * as core from "@actions/core";
import {
  runRepoMode,
  parseFileLine,
  createCachedRpcClient,
  createRetryingRpcClient,
  isTransientRpcError,
  type RepoModeDeps,
  type RpcClientLike,
} from "./repo-mode.js";
import type { ActionInputs } from "./inputs.js";
import type { Report } from "waveforge-stellar";

describe("parseFileLine", () => {
  it("parses path and line number", () => {
    expect(parseFileLine("src/lib.rs:42")).toEqual({
      file: "src/lib.rs",
      line: 42,
    });
  });

  it("parses path, line, and column", () => {
    expect(parseFileLine("contracts/token/src/lib.rs:15:8")).toEqual({
      file: "contracts/token/src/lib.rs",
      line: 15,
    });
  });

  it("returns null when no line number is present", () => {
    expect(parseFileLine("README.md")).toBeNull();
    expect(parseFileLine("missing file path")).toBeNull();
  });

  it("handles Windows drive paths and rejects invalid line numbers or URLs", () => {
    expect(parseFileLine("C:\\repo\\src\\lib.rs:42")).toEqual({
      file: "C:\\repo\\src\\lib.rs",
      line: 42,
    });
    expect(parseFileLine("C:\\repo\\src\\lib.rs:42:9")).toEqual({
      file: "C:\\repo\\src\\lib.rs",
      line: 42,
    });
    expect(parseFileLine("README.md:0")).toBeNull();
    expect(parseFileLine(":42")).toBeNull();
    expect(parseFileLine("src/lib.rs:10:20:30")).toBeNull();
    expect(parseFileLine("https://soroban-testnet.stellar.org:443")).toBeNull();
  });
});

describe("runRepoMode", () => {
  let summaryContent: string;
  let mockSummary: {
    addRaw: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
  };
  let mockCore: {
    setFailed: ReturnType<typeof vi.fn>;
    setOutput: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    summary: typeof mockSummary;
  };

  let defaultInputs: ActionInputs;
  let workspaceRoot: string;

  beforeEach(() => {
    summaryContent = "";
    mockSummary = {
      addRaw: vi.fn().mockImplementation((text: string) => {
        summaryContent += text;
        return mockSummary;
      }),
      write: vi.fn().mockResolvedValue(mockSummary),
    };

    mockCore = {
      setFailed: vi.fn(),
      setOutput: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
      summary: mockSummary,
    };

    workspaceRoot = resolve(import.meta.dirname, "..");

    defaultInputs = {
      mode: "repo",
      minScore: 70,
      network: "testnet",
      rpcUrl: undefined,
      offline: true,
      comment: true,
      dryRun: false,
      failOnLowScore: false,
      failOnWarn: false,
      labelBelowScore: "",
      githubToken: "ghp_dummy_token",
    };
  });

  it("fails clearly if GITHUB_WORKSPACE is missing", async () => {
    const originalEnv = process.env.GITHUB_WORKSPACE;
    delete process.env.GITHUB_WORKSPACE;

    try {
      const deps: RepoModeDeps = {
        core: mockCore as unknown as typeof core,
      };

      await runRepoMode(defaultInputs, deps);

      expect(mockCore.setFailed).toHaveBeenCalledWith(
        expect.stringContaining("GITHUB_WORKSPACE environment variable is missing"),
      );
    } finally {
      if (originalEnv !== undefined) {
        process.env.GITHUB_WORKSPACE = originalEnv;
      }
    }
  });

  it("writes summary and sets outputs using fixture workspace folder", async () => {
    const deps: RepoModeDeps = {
      core: mockCore as unknown as typeof core,
      workspaceRoot,
    };

    const report = await runRepoMode(defaultInputs, deps);

    expect(report).toBeDefined();
    expect(mockSummary.addRaw).toHaveBeenCalled();
    expect(mockSummary.write).toHaveBeenCalled();
    expect(summaryContent).toContain("WaveForge");

    expect(mockCore.setOutput).toHaveBeenCalledWith("score", expect.any(String));
    expect(mockCore.setOutput).toHaveBeenCalledWith("report-json", expect.any(String));
  });

  it("passes offline skips through as skipped", async () => {
    const deps: RepoModeDeps = {
      core: mockCore as unknown as typeof core,
      workspaceRoot,
    };

    defaultInputs.offline = true;
    const report = await runRepoMode(defaultInputs, deps);

    expect(report).toBeDefined();
    const skippedChecks = report?.results.filter((r) => r.status === "skipped");
    expect(skippedChecks?.length).toBeGreaterThan(0);
    // Offline skipped checks must not cause failures on their own
    expect(skippedChecks?.some((r) => r.id === "R8")).toBe(true);
  });

  it("parses file:line evidence and emits annotations for fails and warnings", async () => {
    const mockReport: Report = {
      kind: "repo",
      target: "repo",
      score: 80,
      generatedAt: new Date().toISOString(),
      results: [
        {
          id: "R1",
          title: "License check",
          status: "fail",
          message: "License header missing in source file",
          evidence: ["contracts/counter/src/lib.rs:25"],
        },
        {
          id: "R2",
          title: "Documentation check",
          status: "warn",
          message: "README setup instructions incomplete",
          evidence: ["README.md:12:4"],
        },
        {
          id: "R3",
          title: "Build check",
          status: "pass",
          message: "Build ok",
        },
      ],
    };

    const deps: RepoModeDeps = {
      core: mockCore as unknown as typeof core,
      workspaceRoot,
      runRepoChecks: vi.fn().mockResolvedValue(mockReport),
    };

    await runRepoMode(defaultInputs, deps);

    expect(mockCore.error).toHaveBeenCalledWith("License header missing in source file", {
      file: "contracts/counter/src/lib.rs",
      startLine: 25,
      title: "R1: License check",
    });

    expect(mockCore.warning).toHaveBeenCalledWith("README setup instructions incomplete", {
      file: "README.md",
      startLine: 12,
      title: "R2: Documentation check",
    });
  });

  it("enforces failure rule: fails when any result is fail", async () => {
    const mockReport: Report = {
      kind: "repo",
      target: "repo",
      score: 95,
      generatedAt: new Date().toISOString(),
      results: [
        {
          id: "R1",
          title: "Critical check",
          status: "fail",
          message: "Check failed",
        },
      ],
    };

    const deps: RepoModeDeps = {
      core: mockCore as unknown as typeof core,
      workspaceRoot,
      runRepoChecks: vi.fn().mockResolvedValue(mockReport),
    };

    defaultInputs.failOnLowScore = false;
    await runRepoMode(defaultInputs, deps);

    expect(mockCore.setFailed).toHaveBeenCalledWith("One or more repository checks failed.");
  });

  it("enforces failure rule: fails when fail-on-low-score is true and score < min-score", async () => {
    const mockReport: Report = {
      kind: "repo",
      target: "repo",
      score: 50,
      generatedAt: new Date().toISOString(),
      results: [
        {
          id: "R1",
          title: "Warning check",
          status: "warn",
          message: "Some warning",
        },
      ],
    };

    const deps: RepoModeDeps = {
      core: mockCore as unknown as typeof core,
      workspaceRoot,
      runRepoChecks: vi.fn().mockResolvedValue(mockReport),
    };

    // 1. failOnLowScore: false -> does not fail
    defaultInputs.failOnLowScore = false;
    defaultInputs.minScore = 70;
    await runRepoMode(defaultInputs, deps);
    expect(mockCore.setFailed).not.toHaveBeenCalled();

    // 2. failOnLowScore: true -> fails
    defaultInputs.failOnLowScore = true;
    defaultInputs.minScore = 70;
    await runRepoMode(defaultInputs, deps);
    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining("Repository readiness score 50 is below the minimum threshold 70"),
    );

    // 3. failOnWarn: true fails on warnings even when failOnLowScore is false
    mockCore.setFailed.mockClear();
    defaultInputs.failOnLowScore = false;
    defaultInputs.failOnWarn = true;
    await runRepoMode(defaultInputs, deps);
    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining("fail-on-warn enabled"),
    );
  });

  it("verifies Soroban fixture R7 passes and caches R8 RPC ledger lookups across runs", async () => {
    const sorobanFixtureRoot = resolve(
      import.meta.dirname,
      "..",
      "examples",
      "fixtures",
      "soroban-repo",
    );
    const cacheDir = mkdtempSync(join(tmpdir(), "waveforge-rpc-cache-test-"));

    try {
      const getLedgerEntries = vi.fn().mockImplementation(async (...keys: Array<{ toXdr: (fmt: string) => string }>) => ({
        latestLedger: 500000,
        entries: keys.map((key) => ({
          key,
          liveUntilLedgerSeq: 600000,
          val: {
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
          },
        })),
      }));

      const mockRpc = { getLedgerEntries } as unknown as RpcClientLike;
      defaultInputs.offline = false;

      const deps: RepoModeDeps = {
        core: mockCore as unknown as typeof core,
        workspaceRoot: sorobanFixtureRoot,
        rpc: mockRpc,
        cacheDir,
      };

      const firstReport = await runRepoMode(defaultInputs, deps);
      const secondReport = await runRepoMode(defaultInputs, deps);

      expect(firstReport?.results.find((r) => r.id === "R7")?.status).toBe("pass");
      expect(firstReport?.results.find((r) => r.id === "R8")?.status).toBe("pass");
      expect(secondReport?.results.find((r) => r.id === "R8")?.status).toBe("pass");
      expect(getLedgerEntries).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });

  it("createCachedRpcClient falls back to inner client when cacheDir and RUNNER_TEMP are unset", async () => {
    const origTemp = process.env.RUNNER_TEMP;
    delete process.env.RUNNER_TEMP;
    try {
      const inner = {
        getLedgerEntries: vi.fn().mockResolvedValue({ latestLedger: 1, entries: [] }),
      } as unknown as RpcClientLike;
      const wrapped = createCachedRpcClient(inner, { network: "testnet" });
      expect(wrapped).toBe(inner);
    } finally {
      if (origTemp !== undefined) {
        process.env.RUNNER_TEMP = origTemp;
      }
    }
  });

  it.skipIf(process.env.WAVEFORGE_LIVE_TESTNET !== "1")(
    "live Stellar Testnet: verifies Soroban fixture R7 and R8 on-chain via Soroban RPC",
    async () => {
      const sorobanFixtureRoot = resolve(
        import.meta.dirname,
        "..",
        "examples",
        "fixtures",
        "soroban-repo",
      );
      defaultInputs.offline = false;
      defaultInputs.network = "testnet";

      const report = await runRepoMode(defaultInputs, {
        core: mockCore as unknown as typeof core,
        workspaceRoot: sorobanFixtureRoot,
      });

      expect(report).toBeDefined();
      expect(report?.results.find((r) => r.id === "R7")?.status).toBe("pass");
      expect(report?.results.find((r) => r.id === "R8")?.status).toBe("pass");
      expect(report?.score).toBe(100);
    },
    20000,
  );
});

describe("parseFileLine fuzz", () => {
  it("never throws and always returns positive integer lines for valid inputs", () => {
    const prefixes = [
      "src/lib.rs",
      "contracts/escrow/src/lib.rs",
      "C:\\Users\\dev\\contract.rs",
      "https://soroban-testnet.stellar.org",
      "",
      "   ",
      "a:b",
    ];
    const suffixes = ["", ":0", ":1", ":42", ":42:7", ":10:20:30", ":-5", ":abc", ":"];

    for (const prefix of prefixes) {
      for (const suffix of suffixes) {
        const parsed = parseFileLine(`${prefix}${suffix}`);
        if (parsed !== null) {
          expect(parsed.file.length).toBeGreaterThan(0);
          expect(Number.isSafeInteger(parsed.line)).toBe(true);
          expect(parsed.line).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });
});


describe("createRetryingRpcClient (#15)", () => {
  it("recovers after transient HTTP 429/503 errors with exponential backoff", async () => {
    const delays: number[] = [];
    let calls = 0;
    const inner: RpcClientLike = {
      async getLedgerEntries() {
        calls += 1;
        if (calls === 1) {
          const err = new Error("HTTP 429 Too Many Requests") as Error & { status?: number };
          err.status = 429;
          throw err;
        }
        if (calls === 2) {
          const err = new Error("HTTP 503 Service Unavailable") as Error & { status?: number };
          err.status = 503;
          throw err;
        }
        return { latestLedger: 999, entries: [] };
      },
    };

    const client = createRetryingRpcClient(inner, {
      maxRetries: 2,
      baseDelayMs: 100,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    const res = await client.getLedgerEntries();
    expect(res.latestLedger).toBe(999);
    expect(calls).toBe(3);
    expect(delays).toEqual([100, 200]);
  });

  it("stops after maxRetries exhaustion on persistent transient failures", async () => {
    const delays: number[] = [];
    let calls = 0;
    const inner: RpcClientLike = {
      async getLedgerEntries() {
        calls += 1;
        throw Object.assign(new Error("fetch failed: ETIMEDOUT"), { code: "ETIMEDOUT" });
      },
    };

    const client = createRetryingRpcClient(inner, {
      maxRetries: 2,
      baseDelayMs: 50,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    await expect(client.getLedgerEntries()).rejects.toThrow("ETIMEDOUT");
    expect(calls).toBe(3);
    expect(delays).toEqual([50, 100]);
  });

  it("does not retry non-transient invalid-argument or 400 errors", async () => {
    const delays: number[] = [];
    let calls = 0;
    const inner: RpcClientLike = {
      async getLedgerEntries() {
        calls += 1;
        throw Object.assign(new Error("Invalid argument: malformed ledger key"), { status: 400 });
      },
    };

    const client = createRetryingRpcClient(inner, {
      maxRetries: 2,
      baseDelayMs: 50,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    await expect(client.getLedgerEntries()).rejects.toThrow("Invalid argument");
    expect(calls).toBe(1);
    expect(delays).toEqual([]);
    expect(isTransientRpcError({ status: 400, message: "Bad Request" })).toBe(false);
    expect(isTransientRpcError({ status: 503, message: "Service Unavailable" })).toBe(true);
  });
});
