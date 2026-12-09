import * as core from "@actions/core";
import * as github from "@actions/github";
import { formatJson, formatMarkdown, runIssueLint, type Report } from "waveforge-stellar";
import type { ActionInputs } from "./inputs.js";

export const MARKER = "<!-- waveforge -->";
export const WAVEFORGE_VERSION = "0.1.0";

export interface IssueContextPayload {
  issue?: {
    title?: string;
    body?: string | null;
    number?: number;
    state?: string;
    user?: {
      login?: string;
      type?: string;
    };
    labels?: Array<{ name?: string } | string>;
  };
}

export interface OctokitLike {
  rest: {
    issues: {
      listComments: (params: {
        owner: string;
        repo: string;
        issue_number: number;
        per_page?: number;
        page?: number;
      }) => Promise<{ data: Array<{ id: number; body?: string }> }>;
      createComment: (params: {
        owner: string;
        repo: string;
        issue_number: number;
        body: string;
      }) => Promise<unknown>;
      updateComment: (params: {
        owner: string;
        repo: string;
        comment_id: number;
        body: string;
      }) => Promise<unknown>;
      addLabels?: (params: {
        owner: string;
        repo: string;
        issue_number: number;
        labels: string[];
      }) => Promise<unknown>;
      removeLabel?: (params: {
        owner: string;
        repo: string;
        issue_number: number;
        name: string;
      }) => Promise<unknown>;
    };
  };
}

export interface IssueModeDeps {
  core: typeof core;
  context: {
    payload: IssueContextPayload;
    repo: {
      owner: string;
      repo: string;
    };
  };
  octokit: OctokitLike;
}

function formatGitHubApiError(error: unknown, action: string): string {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
  const message = error instanceof Error ? error.message : String(error);

  if (status === 403) {
    return `GitHub API returned 403 Forbidden while ${action}. Ensure the workflow grants 'permissions: issues: write' (note: pull_request workflows from forks receive a read-only GITHUB_TOKEN). Details: ${message}`;
  }
  if (status === 404) {
    return `GitHub API returned 404 Not Found while ${action}. Verify the repository, issue number, and token scope. Details: ${message}`;
  }
  if (typeof status === "number") {
    return `GitHub API returned HTTP ${status} while ${action}: ${message}`;
  }
  return `GitHub API error while ${action}: ${message}`;
}

export function buildCommentBody(report: Report): string {
  const sections: string[] = [MARKER, formatMarkdown(report)];

  const complexity = report.meta?.suggestedComplexity;
  if (complexity) {
    sections.push(`**Suggested Complexity:** ${complexity}`);
  }

  sections.push(`---\n*Evaluated by WaveForge (waveforge-stellar v${WAVEFORGE_VERSION})*`);

  return sections.join("\n\n");
}

export async function findExistingComment(
  octokit: OctokitLike,
  owner: string,
  repo: string,
  issueNumber: number,
): Promise<number | undefined> {
  let page = 1;
  while (true) {
    const res = await octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: issueNumber,
      per_page: 100,
      page,
    });
    const comments = res.data || [];
    const found = comments.find((c) => c.body?.includes(MARKER));
    if (found) {
      return found.id;
    }
    if (comments.length < 100) {
      return undefined;
    }
    page++;
  }
}

export async function runIssueMode(
  inputs: ActionInputs,
  deps?: IssueModeDeps,
): Promise<Report | undefined> {
  const actualCore = deps?.core ?? core;
  const actualContext = deps?.context ?? github.context;

  const issue = actualContext.payload.issue;
  if (!issue || typeof issue.title !== "string") {
    actualCore.setFailed(
      'Issue payload missing from context. Expected an "issues" event with payload.issue containing title and body.',
    );
    return undefined;
  }

  if (issue.state === "closed") {
    actualCore.info(
      `Skipping issue #${issue.number ?? "unknown"}: issue is closed.`,
    );
    return undefined;
  }

  if (issue.user?.type === "Bot") {
    actualCore.info(
      `Skipping issue #${issue.number ?? "unknown"}: authored by bot account "${issue.user.login ?? "unknown"}".`,
    );
    return undefined;
  }

  const skipLabels = (inputs.skipLabels ?? [])
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l.length > 0);
  if (skipLabels.length > 0 && Array.isArray(issue.labels)) {
    const matchedLabel = issue.labels
      .map((l) => (typeof l === "string" ? l : l?.name ?? ""))
      .find((name) => skipLabels.includes(name.trim().toLowerCase()));
    if (matchedLabel) {
      actualCore.info(
        `Skipping issue #${issue.number ?? "unknown"}: matched skip-labels entry "${matchedLabel}".`,
      );
      return undefined;
    }
  }

  const title = issue.title;
  const body = issue.body ?? "";

  const report = await runIssueLint(body, { title });

  // Outputs
  actualCore.setOutput("score", String(report.score));
  actualCore.setOutput(
    "suggested-complexity",
    report.meta?.suggestedComplexity ?? "",
  );
  actualCore.setOutput("report-json", formatJson(report));

  if (inputs.dryRun) {
    actualCore.info(
      `[dry-run] Skipping GitHub comment API calls for issue #${issue.number ?? "unknown"}. Preview:\n${buildCommentBody(report)}`,
    );
  } else if (inputs.comment) {
    if (!inputs.githubToken && !deps?.octokit) {
      actualCore.setFailed("GitHub token is required to create or update issue comments.");
      return undefined;
    }

    const actualOctokit = deps?.octokit ?? github.getOctokit(inputs.githubToken);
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
    const issueNumber = issue.number;
    if (!issueNumber) {
      actualCore.setFailed("Issue number missing from context payload.");
      return undefined;
    }

    const commentBody = buildCommentBody(report);
    try {
      const existingCommentId = await findExistingComment(
        actualOctokit,
        owner,
        repo,
        issueNumber,
      );

      if (existingCommentId !== undefined) {
        await actualOctokit.rest.issues.updateComment({
          owner,
          repo,
          comment_id: existingCommentId,
          body: commentBody,
        });
        actualCore.info(
          `Updated existing comment ${existingCommentId} on issue #${issueNumber}`,
        );
      } else {
        await actualOctokit.rest.issues.createComment({
          owner,
          repo,
          issue_number: issueNumber,
          body: commentBody,
        });
        actualCore.info(`Created new comment on issue #${issueNumber}`);
      }

      if (inputs.labelBelowScore) {
        if (report.score < inputs.minScore) {
          if (actualOctokit.rest.issues.addLabels) {
            await actualOctokit.rest.issues.addLabels({
              owner,
              repo,
              issue_number: issueNumber,
              labels: [inputs.labelBelowScore],
            });
            actualCore.info(
              `Applied label "${inputs.labelBelowScore}" to issue #${issueNumber} (score ${report.score} < ${inputs.minScore})`,
            );
          }
        } else if (actualOctokit.rest.issues.removeLabel) {
          try {
            await actualOctokit.rest.issues.removeLabel({
              owner,
              repo,
              issue_number: issueNumber,
              name: inputs.labelBelowScore,
            });
            actualCore.info(
              `Removed label "${inputs.labelBelowScore}" from issue #${issueNumber} (score ${report.score} >= ${inputs.minScore})`,
            );
          } catch (labelErr) {
            const labelStatus =
              typeof labelErr === "object" && labelErr !== null && "status" in labelErr
                ? (labelErr as { status?: unknown }).status
                : undefined;
            if (labelStatus !== 404) {
              throw labelErr;
            }
          }
        }
      }
    } catch (error) {
      actualCore.setFailed(
        formatGitHubApiError(error, `commenting on issue #${issueNumber}`),
      );
      return undefined;
    }
  }

  if (inputs.failOnLowScore && report.score < inputs.minScore) {
    actualCore.setFailed(
      `Readiness score ${report.score} is below the minimum threshold ${inputs.minScore}.`,
    );
  }

  return report;
}
