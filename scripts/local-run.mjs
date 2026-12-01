import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "..");
const distEntry = resolve(repoRoot, "dist", "index.js");
const defaultIssueEventPath = resolve(
  repoRoot,
  "examples",
  "events",
  "issue-opened.json",
);

/**
 * Parse CLI arguments into GitHub Actions INPUT_* variables and harness options.
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  /** @type {Record<string, string>} */
  const inputs = {};
  /** @type {string | undefined} */
  let workspacePath;
  /** @type {string | undefined} */
  let eventPath;
  let jsonOutput = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) {
      continue;
    }

    if (arg === "--json") {
      jsonOutput = true;
      continue;
    }

    if (arg.startsWith("--")) {
      const withoutPrefix = arg.slice(2);
      const eqIdx = withoutPrefix.indexOf("=");
      let flagName;
      let flagValue;

      if (eqIdx !== -1) {
        flagName = withoutPrefix.slice(0, eqIdx);
        flagValue = withoutPrefix.slice(eqIdx + 1);
      } else {
        flagName = withoutPrefix;
        const nextArg = argv[i + 1];
        if (nextArg !== undefined && !nextArg.startsWith("--")) {
          flagValue = nextArg;
          i++;
        } else {
          flagValue = "true";
        }
      }

      const normalizedFlag = flagName.trim().toLowerCase();
      if (normalizedFlag === "workspace") {
        workspacePath = resolve(flagValue);
      } else if (normalizedFlag === "event" || normalizedFlag === "event-path") {
        eventPath = resolve(flagValue);
      } else if (normalizedFlag.length > 0) {
        const envKey = `INPUT_${normalizedFlag.replace(/ /g, "_").toUpperCase()}`;
        inputs[envKey] = flagValue;
      }
    } else if (arg.toLowerCase().endsWith(".json") && eventPath === undefined) {
      eventPath = resolve(arg);
    } else if (workspacePath === undefined) {
      workspacePath = resolve(arg);
    } else if (eventPath === undefined) {
      eventPath = resolve(arg);
    }
  }

  return { inputs, workspacePath, eventPath, jsonOutput };
}

/**
 * Parse a GITHUB_OUTPUT file supporting both `key=value` and `key<<delimiter` blocks.
 * @param {string} raw
 * @returns {Record<string, string>}
 */
export function parseGitHubOutputs(raw) {
  /** @type {Record<string, string>} */
  const outputs = {};
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) {
      continue;
    }

    const heredocIdx = line.indexOf("<<");
    if (heredocIdx !== -1) {
      const key = line.slice(0, heredocIdx).trim();
      const delimiter = line.slice(heredocIdx + 2);
      const valueLines = [];
      i++;
      while (i < lines.length && lines[i] !== delimiter) {
        valueLines.push(lines[i]);
        i++;
      }
      if (key) {
        outputs[key] = valueLines.join("\n");
      }
      continue;
    }

    const eqIdx = line.indexOf("=");
    if (eqIdx !== -1) {
      const key = line.slice(0, eqIdx).trim();
      const value = line.slice(eqIdx + 1);
      if (key) {
        outputs[key] = value;
      }
    }
  }

  return outputs;
}

/**
 * Parse GitHub Actions `::error` and `::warning` workflow command annotations from stdout.
 * @param {string} stdout
 */
export function parseWorkflowAnnotations(stdout) {
  /** @type {Array<{ level: "error" | "warning"; file?: string; line?: number; title?: string; message: string }>} */
  const annotations = [];
  const lines = stdout.split(/\r?\n/);

  for (const line of lines) {
    const match = /^::(error|warning)(?:\s+([^:]+))?::(.*)$/.exec(line);
    if (!match || !match[1]) {
      continue;
    }
    const level = match[1] === "error" ? "error" : "warning";
    const propsRaw = match[2] ?? "";
    const message = (match[3] ?? "").trim();

    /** @type {{ level: "error" | "warning"; file?: string; line?: number; title?: string; message: string }} */
    const item = { level, message };
    if (propsRaw) {
      for (const part of propsRaw.split(",")) {
        const eqIdx = part.indexOf("=");
        if (eqIdx === -1) {
          continue;
        }
        const propKey = part.slice(0, eqIdx).trim();
        const propVal = part.slice(eqIdx + 1).trim();
        if (propKey === "file" && propVal) {
          item.file = propVal;
        } else if (propKey === "line" && propVal) {
          const parsedLine = Number.parseInt(propVal, 10);
          if (!Number.isNaN(parsedLine)) {
            item.line = parsedLine;
          }
        } else if (propKey === "title" && propVal) {
          item.title = propVal;
        }
      }
    }
    annotations.push(item);
  }

  return annotations;
}

function main() {
  const { inputs, workspacePath, eventPath, jsonOutput } = parseCliArgs(
    process.argv.slice(2),
  );

  const mode = (inputs["INPUT_MODE"] ?? "issue").trim().toLowerCase();
  if (mode === "issue" && inputs["INPUT_DRY-RUN"] !== "true") {
    inputs["INPUT_COMMENT"] = "false";
  }

  const tempDir = mkdtempSync(join(tmpdir(), "waveforge-local-run-"));
  const summaryPath = join(tempDir, "step-summary.md");
  const outputPath = join(tempDir, "github-output.txt");
  writeFileSync(summaryPath, "", "utf8");
  writeFileSync(outputPath, "", "utf8");

  try {
    /** @type {Record<string, string | undefined>} */
    const childEnv = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (
        !key.startsWith("INPUT_") &&
        key !== "GITHUB_OUTPUT" &&
        key !== "GITHUB_ENV" &&
        key !== "GITHUB_STATE" &&
        key !== "GITHUB_PATH" &&
        key !== "GITHUB_STEP_SUMMARY" &&
        key !== "GITHUB_EVENT_PATH" &&
        key !== "GITHUB_WORKSPACE"
      ) {
        childEnv[key] = value;
      }
    }

    Object.assign(childEnv, inputs);
    childEnv["GITHUB_WORKSPACE"] = workspacePath ?? process.cwd();
    childEnv["GITHUB_STEP_SUMMARY"] = summaryPath;
    childEnv["GITHUB_OUTPUT"] = outputPath;

    if (mode === "issue") {
      childEnv["GITHUB_EVENT_PATH"] = eventPath ?? defaultIssueEventPath;
    } else if (eventPath !== undefined) {
      childEnv["GITHUB_EVENT_PATH"] = eventPath;
    }

    const result = spawnSync(process.execPath, [distEntry], {
      env: childEnv,
      encoding: "utf8",
    });

    const stdout = result.stdout ?? "";
    const stderr = result.stderr ?? "";
    const outputs = parseGitHubOutputs(readFileSync(outputPath, "utf8"));
    const annotations = parseWorkflowAnnotations(stdout);
    const summaryContent = readFileSync(summaryPath, "utf8");

    if (jsonOutput) {
      process.stdout.write(
        `${JSON.stringify(
          {
            exitCode: result.status ?? 1,
            outputs,
            annotations,
            summary: summaryContent,
          },
          null,
          2,
        )}\n`,
      );
    } else {
      if (stdout.length > 0) {
        process.stdout.write(stdout);
      }
      if (stderr.length > 0) {
        process.stderr.write(stderr);
      }

      process.stdout.write("\n--- GITHUB_OUTPUT ---\n");
      const outputKeys = Object.keys(outputs);
      if (outputKeys.length > 0) {
        for (const key of outputKeys) {
          const val = outputs[key] ?? "";
          const preview =
            key === "report-json" && val.length > 160
              ? `${val.slice(0, 160)}... (${val.length} chars)`
              : val;
          process.stdout.write(`${key}=${preview}\n`);
        }
      } else {
        process.stdout.write("(empty)\n");
      }

      if (annotations.length > 0) {
        process.stdout.write("\n--- ANNOTATIONS ---\n");
        for (const ann of annotations) {
          const loc = ann.file
            ? ` (${ann.file}${ann.line ? `:${ann.line}` : ""})`
            : "";
          const title = ann.title ? `[${ann.title}] ` : "";
          process.stdout.write(
            `${ann.level.toUpperCase()}${loc}: ${title}${ann.message}\n`,
          );
        }
      }

      process.stdout.write("\n--- GITHUB_STEP_SUMMARY ---\n");
      if (summaryContent.length > 0) {
        process.stdout.write(summaryContent);
        if (!summaryContent.endsWith("\n")) {
          process.stdout.write("\n");
        }
      } else {
        process.stdout.write("(empty)\n");
      }
    }

    if (result.error) {
      throw result.error;
    }
    process.exitCode = result.status ?? 1;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(import.meta.filename)
) {
  main();
}
