import * as core from "@actions/core";
import * as github from "@actions/github";
import { formatJson, formatMarkdown, runIssueLint, type Report } from "waveforge-stellar";
import type { ActionInputs } from "./inputs.js";

export interface PullRequestContextPayload {
  pull_request?: {
    number?: number;
    title?: string;
    body?: string | null;
  };
}

export interface PullRequestOctokitLike {
  rest: {
    issues: {
      get: (params: {
        owner: string;
        repo: string;
        issue_number: number;
      }) => Promise<{
        data: {
          number: number;
          title: string;
          body?: string | null;
        };
      }>;
    };
  };
}

export interface PullRequestModeDeps {
  core?: typeof core;
  context?: {
    payload: PullRequestContextPayload;
    repo: {
      owner: string;
      repo: string;
    };
  };
  octokit?: PullRequestOctokitLike;
}

const CLOSING_ISSUE_REGEX =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi;

export function extractLinkedIssueNumbers(body: string): number[] {
  const seen = new Set<number>();
  const numbers: number[] = [];
  CLOSING_ISSUE_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = CLOSING_ISSUE_REGEX.exec(body)) !== null) {
    const raw = match[1];
    if (!raw) {
      continue;
    }
    const parsed = Number.parseInt(raw, 10);
    if (Number.isSafeInteger(parsed) && parsed > 0 && !seen.has(parsed)) {
      seen.add(parsed);
      numbers.push(parsed);
    }
  }

  return numbers;
}

function formatPrGitHubError(error: unknown, issueNumber: number): string {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
  const message = error instanceof Error ? error.message : String(error);

  if (status === 403) {
    return `GitHub API returned 403 Forbidden while fetching linked issue #${issueNumber}. Ensure the workflow grants 'permissions: issues: read'. Details: ${message}`;
  }
  if (status === 404) {
    return `Linked issue #${issueNumber} was not found (HTTP 404). Verify the issue number in the pull request description. Details: ${message}`;
  }
  return `Failed to fetch linked issue #${issueNumber} from GitHub API: ${message}`;
}

export async function runPullRequestMode(
  inputs: ActionInputs,
  deps?: PullRequestModeDeps,
): Promise<Report | undefined> {
  const actualCore = deps?.core ?? core;
  const actualContext = deps?.context ?? github.context;

  const pr = actualContext.payload.pull_request;
  if (!pr || typeof pr.number !== "number") {
    actualCore.setFailed(
      'Pull request payload missing from context. Expected a "pull_request" event with payload.pull_request.',
    );
    return undefined;
  }

  const linkedNumbers = extractLinkedIssueNumbers(pr.body ?? "");
  const linkedIssueNumber = linkedNumbers[0];
  if (linkedIssueNumber === undefined) {
    actualCore.warning(
      `Pull request #${pr.number} does not contain a closing issue reference (e.g., "Closes #123"). Skipping linked-issue lint.`,
    );
    return undefined;
  }

  if (!inputs.githubToken && !deps?.octokit) {
    actualCore.setFailed(
      "GitHub token is required to fetch the linked issue in pull_request mode.",
    );
    return undefined;
  }

  let owner: string;
  let repo: string;
  try {
    ({ owner, repo } = actualContext.repo);
  } catch (error) {
    actualCore.setFailed(
      `Repository context missing (GITHUB_REPOSITORY): ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }

  const actualOctokit = deps?.octokit ?? github.getOctokit(inputs.githubToken);
  let linkedIssue: { number: number; title: string; body?: string | null };
  try {
    const response = await actualOctokit.rest.issues.get({
      owner,
      repo,
      issue_number: linkedIssueNumber,
    });
    linkedIssue = response.data;
  } catch (error) {
    actualCore.setFailed(formatPrGitHubError(error, linkedIssueNumber));
    return undefined;
  }

  const report = await runIssueLint(linkedIssue.body ?? "", {
    title: linkedIssue.title,
  });

  const markdown = formatMarkdown(report);
  if (inputs.dryRun) {
    actualCore.info(
      `[dry-run] Linked issue #${linkedIssueNumber} lint report:\n${markdown}`,
    );
  }
  await actualCore.summary.addRaw(markdown, true).write();

  actualCore.setOutput("score", String(report.score));
  actualCore.setOutput(
    "suggested-complexity",
    report.meta?.suggestedComplexity ?? "",
  );
  actualCore.setOutput("report-json", formatJson(report));

  if (inputs.failOnLowScore && report.score < inputs.minScore) {
    actualCore.setFailed(
      `Linked issue #${linkedIssueNumber} readiness score ${report.score} is below the minimum threshold ${inputs.minScore}.`,
    );
  }

  return report;
}
