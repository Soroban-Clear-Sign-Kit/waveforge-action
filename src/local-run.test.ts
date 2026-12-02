import { describe, it, expect, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type * as core from "@actions/core";
import { runIssueMode, type IssueContextPayload, type OctokitLike } from "./issue-mode.js";

const repoRoot = resolve(import.meta.dirname, "..");
const issueEventPath = resolve(repoRoot, "examples", "events", "issue-opened.json");
const localRunScript = resolve(repoRoot, "scripts", "local-run.mjs");

describe("examples/events/issue-opened.json", () => {
  it("exists and contains a realistic GitHub issues opened payload", () => {
    expect(existsSync(issueEventPath)).toBe(true);
    const raw = readFileSync(issueEventPath, "utf8");
    const parsed = JSON.parse(raw) as {
      action?: string;
      issue?: { number?: number; title?: string; body?: string };
      repository?: { name?: string; owner?: { login?: string } };
    };

    expect(parsed.action).toBe("opened");
    expect(typeof parsed.issue?.number).toBe("number");
    expect(parsed.issue?.title).toBeTruthy();
    expect(parsed.issue?.body).toContain("## Description");
    expect(parsed.issue?.body).toContain("## Done when");
    expect(parsed.repository?.name).toBeTruthy();
    expect(parsed.repository?.owner?.login).toBeTruthy();
  });

  it("produces a valid issue lint report in runIssueMode with comment=false", async () => {
    const payload = JSON.parse(readFileSync(issueEventPath, "utf8")) as IssueContextPayload & {
      repository: { name: string; owner: { login: string } };
    };

    const mockCore = {
      setOutput: vi.fn(),
      setFailed: vi.fn(),
      info: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      debug: vi.fn(),
    };

    const report = await runIssueMode(
      {
        mode: "issue",
        minScore: 70,
        network: "testnet",
        rpcUrl: undefined,
        offline: false,
        comment: false,
        dryRun: false,
        failOnLowScore: true,
        failOnWarn: false,
        labelBelowScore: "",
      commentHeader: "",
        githubToken: "",
      },
      {
        core: mockCore as unknown as typeof core,
        context: {
          payload,
          repo: {
            owner: payload.repository.owner.login,
            repo: payload.repository.name,
          },
        },
        octokit: {} as OctokitLike,
      },
    );

    expect(report).toBeDefined();
    expect(report?.kind).toBe("issue");
    expect(report?.score).toBeGreaterThanOrEqual(70);
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });
});

describe("scripts/local-run.mjs", () => {
  it("runs repo mode offline on this repository and prints the job summary", () => {
    const res = spawnSync(
      process.execPath,
      [localRunScript, "--mode", "repo", "--offline", "true", repoRoot],
      {
        cwd: repoRoot,
        encoding: "utf8",
      },
    );

    expect(res.status).toBe(0);
    expect(res.stdout).toContain("waveforge-action ready");
    expect(res.stdout).toContain("--- GITHUB_OUTPUT ---");
    expect(res.stdout).toContain("score=");
    expect(res.stdout).toContain("report-json=");
    expect(res.stdout).toContain("--- GITHUB_STEP_SUMMARY ---");
    expect(res.stdout).toContain("## WaveForge Repository Report");
    expect(res.stdout).toContain("| SKIP | R8 |");
  });

  it("runs issue mode on example event with INPUT_COMMENT=false (no API call)", () => {
    const res = spawnSync(
      process.execPath,
      [localRunScript, "--mode", "issue", issueEventPath],
      {
        cwd: repoRoot,
        encoding: "utf8",
      },
    );

    expect(res.status).toBe(0);
    expect(res.stdout).toContain("waveforge-action ready");
    expect(res.stdout).toContain("--- GITHUB_OUTPUT ---");
    expect(res.stdout).toContain("score=100");
    expect(res.stdout).toContain("suggested-complexity=High");
    expect(res.stdout).toContain("report-json=");
    expect(res.stdout).toContain("--- GITHUB_STEP_SUMMARY ---");
  });

  it("supports --json structured output on the Soroban fixture workspace", () => {
    const sorobanFixture = resolve(repoRoot, "examples", "fixtures", "soroban-repo");
    const res = spawnSync(
      process.execPath,
      [localRunScript, "--mode", "repo", "--offline", "true", "--json", sorobanFixture],
      {
        cwd: repoRoot,
        encoding: "utf8",
      },
    );

    expect(res.status).toBe(0);
    const parsed = JSON.parse(res.stdout) as {
      exitCode: number;
      outputs: Record<string, string>;
      annotations: unknown[];
      summary: string;
    };
    expect(parsed.exitCode).toBe(0);
    expect(parsed.outputs["score"]).toBe("100");
    expect(parsed.summary).toContain("## WaveForge Repository Report");
    const report = JSON.parse(parsed.outputs["report-json"] ?? "{}") as {
      results: Array<{ id: string; status: string }>;
    };
    expect(report.results.find((r) => r.id === "R7")?.status).toBe("pass");
  });

  it("forwards hyphenated INPUT_* flags and propagates failure exit code", () => {
    const tempEventDir = mkdtempSync(join(tmpdir(), "waveforge-low-score-"));
    const lowScoreEventPath = join(tempEventDir, "low-issue.json");
    writeFileSync(
      lowScoreEventPath,
      JSON.stringify({
        action: "opened",
        issue: {
          number: 1,
          title: "Short issue",
          body: "## Description\nBrief context.\n\n## Done when\n- [ ] Item 1\n- [ ] Item 2",
        },
      }),
      "utf8",
    );

    try {
      const res = spawnSync(
        process.execPath,
        [
          localRunScript,
          "--mode",
          "issue",
          "--min-score",
          "100",
          "--fail-on-low-score",
          "true",
          lowScoreEventPath,
        ],
        {
          cwd: repoRoot,
          encoding: "utf8",
        },
      );

      expect(res.status).toBe(1);
      expect(res.stdout).toContain("below the minimum threshold 100");
    } finally {
      rmSync(tempEventDir, { recursive: true, force: true });
    }
  });
});
