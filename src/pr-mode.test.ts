import { describe, it, expect, vi, beforeEach } from "vitest";
import type * as core from "@actions/core";
import {
  extractLinkedIssueNumbers,
  runPullRequestMode,
  type PullRequestModeDeps,
  type PullRequestOctokitLike,
} from "./pr-mode.js";
import type { ActionInputs } from "./inputs.js";

describe("extractLinkedIssueNumbers", () => {
  it("extracts Closes, Fixes, and Resolves references deduplicated in order", () => {
    const body = [
      "Summary of changes",
      "Closes #12",
      "fixes #7 and resolves #12",
      "Closed #99",
    ].join("\n");

    expect(extractLinkedIssueNumbers(body)).toEqual([12, 7, 99]);
  });

  it("ignores non-closing references and #0", () => {
    expect(extractLinkedIssueNumbers("Related to #42 and Closes #0")).toEqual([]);
  });

  it("fuzz: handles arbitrary text without throwing and only returns positive integers", () => {
    const keywords = ["Closes", "closes", "Fixed", "Resolves", "Ref", "See", ""];
    const samples = [
      "",
      "Closes #1",
      "Fixes #99999999999999999999999999",
      "Resolves #-5",
      "Close #0",
      "Closes   #42\r\nFixes\t#43",
    ];
    for (let i = 0; i < 60; i++) {
      const kw = keywords[i % keywords.length] ?? "";
      samples.push(`${kw} #${i} and ${kw} #${i % 7}`);
    }

    for (const sample of samples) {
      const result = extractLinkedIssueNumbers(sample);
      for (const n of result) {
        expect(Number.isSafeInteger(n)).toBe(true);
        expect(n).toBeGreaterThan(0);
      }
      expect(new Set(result).size).toBe(result.length);
    }
  });
});

describe("runPullRequestMode", () => {
  let summaryContent: string;
  let mockSummary: {
    addRaw: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
  };
  let mockCore: {
    setFailed: ReturnType<typeof vi.fn>;
    setOutput: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    summary: typeof mockSummary;
  };
  let mockOctokit: {
    rest: {
      issues: {
        get: ReturnType<typeof vi.fn>;
      };
    };
  };
  let defaultInputs: ActionInputs;
  let mockDeps: PullRequestModeDeps;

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
      warning: vi.fn(),
      info: vi.fn(),
      summary: mockSummary,
    };
    mockOctokit = {
      rest: {
        issues: {
          get: vi.fn().mockResolvedValue({
            data: {
              number: 42,
              title: "Add multi-signer escrow verification",
              body: [
                "## Description",
                "Implement multi-signer verification for Soroban escrow contract.",
                "## Requirements",
                "- Check threshold weights",
                "## Done when",
                "- [ ] Implemented in contracts/escrow/src/lib.rs with require_auth",
                "- [ ] Unit tests pass under cargo test and stellar contract build",
                "## Files to touch",
                "- contracts/escrow/src/lib.rs",
                "## Suggested execution",
                "1. Add signer storage and auth checks",
                "Complexity: High",
              ].join("\n"),
            },
          }),
        },
      },
    };
    defaultInputs = {
      mode: "pull_request",
      minScore: 70,
      network: "testnet",
      rpcUrl: undefined,
      offline: false,
      comment: true,
      dryRun: false,
      failOnLowScore: false,
      failOnWarn: false,
      labelBelowScore: "",
      commentHeader: "",
      githubToken: "ghp_test_token",
    };
    mockDeps = {
      core: mockCore as unknown as typeof core,
      context: {
        payload: {
          pull_request: {
            number: 15,
            title: "feat: implement escrow verification",
            body: "## Summary\nCloses #42\n",
          },
        },
        repo: {
          owner: "test-owner",
          repo: "test-repo",
        },
      },
      octokit: mockOctokit as unknown as PullRequestOctokitLike,
    };
  });

  it("fails when pull_request payload is missing", async () => {
    mockDeps.context = {
      payload: {},
      repo: { owner: "test-owner", repo: "test-repo" },
    };

    await runPullRequestMode(defaultInputs, mockDeps);

    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining("Pull request payload missing"),
    );
  });

  it("warns and skips when no closing issue reference is found", async () => {
    if (mockDeps.context?.payload.pull_request) {
      mockDeps.context.payload.pull_request.body = "Small refactor without issue link.";
    }

    const report = await runPullRequestMode(defaultInputs, mockDeps);

    expect(report).toBeUndefined();
    expect(mockCore.warning).toHaveBeenCalledWith(
      expect.stringContaining("does not contain a closing issue reference"),
    );
    expect(mockOctokit.rest.issues.get).not.toHaveBeenCalled();
  });

  it("fetches linked issue, lints it, writes summary, and sets outputs", async () => {
    const report = await runPullRequestMode(defaultInputs, mockDeps);

    expect(report).toBeDefined();
    expect(mockOctokit.rest.issues.get).toHaveBeenCalledWith({
      owner: "test-owner",
      repo: "test-repo",
      issue_number: 42,
    });
    expect(mockSummary.addRaw).toHaveBeenCalled();
    expect(mockSummary.write).toHaveBeenCalled();
    expect(summaryContent).toContain("WaveForge");
    expect(mockCore.setOutput).toHaveBeenCalledWith("score", expect.any(String));
    expect(mockCore.setOutput).toHaveBeenCalledWith("suggested-complexity", expect.any(String));
    expect(mockCore.setOutput).toHaveBeenCalledWith("report-json", expect.any(String));
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });

  it("reports actionable error when linked issue returns 404", async () => {
    const err404 = Object.assign(new Error("Not Found"), { status: 404 });
    mockOctokit.rest.issues.get.mockRejectedValueOnce(err404);

    const report = await runPullRequestMode(defaultInputs, mockDeps);

    expect(report).toBeUndefined();
    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining("Linked issue #42 was not found (HTTP 404)"),
    );
  });

  it("fails when fail-on-low-score is true and linked issue score is below min-score", async () => {
    mockOctokit.rest.issues.get.mockResolvedValueOnce({
      data: { number: 42, title: "Sparse", body: "too short" },
    });
    defaultInputs.failOnLowScore = true;
    defaultInputs.minScore = 90;

    await runPullRequestMode(defaultInputs, mockDeps);

    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining("Linked issue #42 readiness score"),
    );
  });

  it("lints all unique linked closing issues and enforces threshold against the lowest score", async () => {
    if (mockDeps.context?.payload.pull_request) {
      mockDeps.context.payload.pull_request.body = "Closes #42 and Fixes #43";
    }
    mockOctokit.rest.issues.get
      .mockResolvedValueOnce({
        data: {
          number: 42,
          title: "Complete Soroban issue",
          body: [
            "## Description",
            "Implement multi-signer verification for Soroban escrow contract.",
            "## Requirements",
            "- Check threshold weights",
            "## Done when",
            "- [ ] Implemented in contracts/escrow/src/lib.rs with require_auth",
            "- [ ] Unit tests pass under cargo test and stellar contract build",
            "## Files to touch",
            "- contracts/escrow/src/lib.rs",
            "## Suggested execution",
            "1. Add signer storage and auth checks",
            "Complexity: High",
          ].join("\n"),
        },
      })
      .mockResolvedValueOnce({
        data: {
          number: 43,
          title: "Sparse issue",
          body: "minimal",
        },
      });

    defaultInputs.failOnLowScore = true;
    defaultInputs.minScore = 80;

    await runPullRequestMode(defaultInputs, mockDeps);

    expect(mockOctokit.rest.issues.get).toHaveBeenCalledTimes(2);
    expect(summaryContent).toContain("Complete Soroban issue");
    expect(summaryContent).toContain("Sparse issue");
    expect(mockCore.setFailed).toHaveBeenCalledWith(
      expect.stringContaining("#43"),
    );
  });
});
