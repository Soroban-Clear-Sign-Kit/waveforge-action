import * as core from "@actions/core";
import * as github from "@actions/github";
import { readInputs } from "./inputs.js";
import { runIssueMode } from "./issue-mode.js";
import { runPullRequestMode } from "./pr-mode.js";
import { runRepoMode } from "./repo-mode.js";

export async function run(): Promise<void> {
  try {
    const inputs = readInputs();
    if (!inputs) {
      return;
    }

    core.info("waveforge-action ready");

    if (inputs.mode === "issue") {
      const octokit = inputs.githubToken
        ? github.getOctokit(inputs.githubToken)
        : undefined;
      await runIssueMode(
        inputs,
        octokit ? { core, context: github.context, octokit } : undefined,
      );
    } else if (inputs.mode === "pull_request") {
      const octokit = inputs.githubToken
        ? github.getOctokit(inputs.githubToken)
        : undefined;
      await runPullRequestMode(
        inputs,
        octokit ? { core, context: github.context, octokit } : { core, context: github.context },
      );
    } else {
      await runRepoMode(inputs, { core });
    }
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}

void run();
