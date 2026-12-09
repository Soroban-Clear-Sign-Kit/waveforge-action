import * as core from "@actions/core";

export type Mode = "issue" | "repo" | "pull_request";
export type Network = "testnet" | "mainnet";

export interface ActionInputs {
  mode: Mode;
  minScore: number;
  network: Network;
  rpcUrl?: string;
  offline: boolean;
  comment: boolean;
  dryRun: boolean;
  failOnLowScore: boolean;
  failOnWarn: boolean;
  labelBelowScore: string;
  skipLabels?: string[];
  githubToken: string;
}

export function readInputs(): ActionInputs | null {
  try {
    const modeRaw = core.getInput("mode") || "issue";
    if (modeRaw !== "issue" && modeRaw !== "repo" && modeRaw !== "pull_request") {
      core.setFailed(
        `Invalid mode: "${modeRaw}". Must be "issue", "repo", or "pull_request".`,
      );
      return null;
    }

    const minScoreRaw = core.getInput("min-score") || "70";
    const minScore = Number(minScoreRaw);
    if (!Number.isInteger(minScore) || minScore < 0 || minScore > 100) {
      core.setFailed(
        `Invalid min-score: "${minScoreRaw}". Must be an integer between 0 and 100.`,
      );
      return null;
    }

    const networkRaw = core.getInput("network") || "testnet";
    if (networkRaw !== "testnet" && networkRaw !== "mainnet") {
      core.setFailed(
        `Invalid network: "${networkRaw}". Must be "testnet" or "mainnet".`,
      );
      return null;
    }

    const offline = core.getInput("offline")
      ? core.getBooleanInput("offline")
      : false;
    const comment = core.getInput("comment")
      ? core.getBooleanInput("comment")
      : true;
    const dryRun = core.getInput("dry-run")
      ? core.getBooleanInput("dry-run")
      : false;
    const failOnLowScore = core.getInput("fail-on-low-score")
      ? core.getBooleanInput("fail-on-low-score")
      : false;
    const failOnWarn = core.getInput("fail-on-warn")
      ? core.getBooleanInput("fail-on-warn")
      : false;
    const labelBelowScore = core.getInput("label-below-score").trim();
    const skipLabels = core
      .getInput("skip-labels")
      .split(",")
      .map((l) => l.trim().toLowerCase())
      .filter((l) => l.length > 0);

    const rpcUrl = core.getInput("rpc-url") || undefined;
    if (rpcUrl) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rpcUrl);
      } catch {
        core.setFailed(
          `Invalid rpc-url: "${rpcUrl}". Must be a valid http(s) URL.`,
        );
        return null;
      }
      if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
        core.setFailed(
          `Invalid rpc-url: "${rpcUrl}". Must use http:// or https:// protocol.`,
        );
        return null;
      }
    }
    if (networkRaw === "mainnet" && !offline && !rpcUrl) {
      core.setFailed('Network "mainnet" requires an explicit "rpc-url" input.');
      return null;
    }

    const githubToken = core.getInput("github-token");
    if (githubToken) {
      core.setSecret(githubToken);
    }

    return {
      mode: modeRaw,
      minScore,
      network: networkRaw,
      rpcUrl,
      offline,
      comment,
      dryRun,
      failOnLowScore,
      failOnWarn,
      labelBelowScore,
      skipLabels,
      githubToken,
    };
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
    return null;
  }
}
