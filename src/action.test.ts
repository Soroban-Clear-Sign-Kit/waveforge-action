import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { parse } from "yaml";
import { resolve } from "node:path";
import { runIssueLint } from "waveforge-stellar";
import { WAVEFORGE_VERSION } from "./issue-mode.js";

describe("action.yml", () => {
  const actionPath = resolve(import.meta.dirname, "..", "action.yml");
  const raw = readFileSync(actionPath, "utf8");
  const action = parse(raw) as Record<string, unknown>;

  it("parses as valid YAML", () => {
    expect(action).toBeDefined();
    expect(typeof action).toBe("object");
  });

  it("has required top-level fields", () => {
    expect(action["name"]).toBe("WaveForge");
    expect(action["description"]).toBeTruthy();
    expect(action["runs"]).toBeDefined();
  });

  it("uses node20 runtime", () => {
    const runs = action["runs"] as Record<string, unknown>;
    expect(runs["using"]).toBe("node20");
  });

  it("main file exists on disk", () => {
    const runs = action["runs"] as Record<string, unknown>;
    const mainFile = runs["main"] as string;
    const mainPath = resolve(import.meta.dirname, "..", mainFile);
    expect(existsSync(mainPath)).toBe(true);
  });

  it("declares all required inputs with defaults", () => {
    const inputs = action["inputs"] as Record<string, Record<string, unknown>>;
    expect(inputs).toBeDefined();

    expect(inputs["mode"]?.["default"]).toBe("issue");
    expect(inputs["min-score"]?.["default"]).toBe("70");
    expect(inputs["network"]?.["default"]).toBe("testnet");
    expect(inputs["rpc-url"]).toBeDefined();
    expect(inputs["offline"]?.["default"]).toBe("false");
    expect(inputs["comment"]?.["default"]).toBe("true");
    expect(inputs["dry-run"]?.["default"]).toBe("false");
    expect(inputs["fail-on-low-score"]?.["default"]).toBe("false");
    expect(inputs["fail-on-warn"]?.["default"]).toBe("false");
    expect(inputs["label-below-score"]?.["default"]).toBe("");
    expect(inputs["github-token"]?.["default"]).toBe("${{ github.token }}");
  });

  it("declares non-empty branding icon and color for GitHub Marketplace", () => {
    const branding = action["branding"] as Record<string, unknown> | undefined;
    expect(branding).toBeDefined();
    expect(typeof branding?.["icon"]).toBe("string");
    expect((branding?.["icon"] as string).trim().length).toBeGreaterThan(0);
    expect(typeof branding?.["color"]).toBe("string");
    expect((branding?.["color"] as string).trim().length).toBeGreaterThan(0);
  });

  it("declares all required outputs", () => {
    const outputs = action["outputs"] as Record<string, Record<string, unknown>>;
    expect(outputs).toBeDefined();

    expect(outputs["score"]).toBeDefined();
    expect(outputs["suggested-complexity"]).toBeDefined();
    expect(outputs["report-json"]).toBeDefined();
  });
});

describe("ci.yml", () => {
  const ciPath = resolve(import.meta.dirname, "..", ".github", "workflows", "ci.yml");
  const raw = readFileSync(ciPath, "utf8");
  const ci = parse(raw) as Record<string, unknown>;

  it("parses as valid YAML", () => {
    expect(ci).toBeDefined();
    expect(typeof ci).toBe("object");
  });

  it("triggers on pull_request and push to main", () => {
    const on = ci["on"] as Record<string, unknown>;
    expect(on).toBeDefined();
    expect(on["pull_request"]).toBeDefined();
    const push = on["push"] as Record<string, unknown>;
    expect(push).toBeDefined();
    expect(push["branches"]).toEqual(["main"]);
  });

  it("defines CI job with Node 20 and dist check", () => {
    const jobs = ci["jobs"] as Record<string, unknown>;
    expect(jobs["ci"]).toBeDefined();
    const ciJob = jobs["ci"] as Record<string, unknown>;
    expect(ciJob["runs-on"]).toBe("ubuntu-latest");

    const steps = ciJob["steps"] as Array<Record<string, unknown>>;
    expect(steps.length).toBeGreaterThan(0);

    const stepRuns = steps.map((s) => s["run"] || s["uses"]);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("actions/checkout"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("pnpm/action-setup"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("actions/setup-node"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("--frozen-lockfile"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("pnpm lint"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("pnpm typecheck"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("pnpm test"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("pnpm build"))).toBe(true);
    expect(stepRuns.some((r) => typeof r === "string" && r.includes("git diff --exit-code -- dist/"))).toBe(true);
  });
});

describe("self-test.yml", () => {
  const selfTestPath = resolve(import.meta.dirname, "..", ".github", "workflows", "self-test.yml");
  const raw = readFileSync(selfTestPath, "utf8");
  const wf = parse(raw) as Record<string, unknown>;

  it("parses as valid YAML and triggers on pull_request and workflow_dispatch", () => {
    expect(wf).toBeDefined();
    const on = wf["on"] as Record<string, unknown>;
    expect(on).toBeDefined();
    expect("pull_request" in on).toBe(true);
    expect("workflow_dispatch" in on).toBe(true);
  });

  it("runs ./ with mode repo, offline true, and permissions contents: read", () => {
    const topPerms = wf["permissions"] as Record<string, unknown> | undefined;
    const jobs = wf["jobs"] as Record<string, Record<string, unknown>>;
    const job = jobs["self-test"];
    expect(job).toBeDefined();

    const jobPerms = (job?.["permissions"] ?? topPerms) as Record<string, unknown>;
    expect(jobPerms?.["contents"]).toBe("read");

    const steps = job?.["steps"] as Array<Record<string, unknown>>;
    const selfStep = steps.find((s) => s["uses"] === "./");
    expect(selfStep).toBeDefined();
    const withBlock = selfStep?.["with"] as Record<string, unknown>;
    expect(withBlock?.["mode"]).toBe("repo");
    expect(String(withBlock?.["offline"])).toBe("true");
  });
});

describe("example workflows", () => {
  const examplesDir = resolve(import.meta.dirname, "..", "examples");

  it("parses examples/issue-lint.yml with permissions issues: write and uses Soroban-Clear-Sign-Kit/waveforge-action@v1", () => {
    const raw = readFileSync(resolve(examplesDir, "issue-lint.yml"), "utf8");
    const wf = parse(raw) as Record<string, unknown>;
    expect(wf).toBeDefined();

    const jobs = wf["jobs"] as Record<string, Record<string, unknown>>;
    const job = jobs["issue-lint"];
    expect(job).toBeDefined();

    const perms = (job?.["permissions"] ?? wf["permissions"]) as Record<string, unknown>;
    expect(perms?.["issues"]).toBe("write");

    const steps = job?.["steps"] as Array<Record<string, unknown>>;
    const actionStep = steps.find(
      (s) => s["uses"] === "Soroban-Clear-Sign-Kit/waveforge-action@v1",
    );
    expect(actionStep).toBeDefined();
    const withBlock = actionStep?.["with"] as Record<string, unknown>;
    expect(withBlock?.["mode"]).toBe("issue");
  });

  it("parses examples/pr-lint.yml with permissions issues: read and uses Soroban-Clear-Sign-Kit/waveforge-action@v1", () => {
    const raw = readFileSync(resolve(examplesDir, "pr-lint.yml"), "utf8");
    const wf = parse(raw) as Record<string, unknown>;
    expect(wf).toBeDefined();
    const on = wf["on"] as Record<string, unknown>;
    expect(on).toBeDefined();
    const pullRequest = on["pull_request"] as Record<string, unknown>;
    expect(pullRequest).toBeDefined();
    expect(pullRequest["types"]).toEqual(["opened", "edited", "reopened"]);
    const jobs = wf["jobs"] as Record<string, Record<string, unknown>>;
    const job = jobs["pr-lint"];
    expect(job).toBeDefined();
    const perms = (job?.["permissions"] ?? wf["permissions"]) as Record<string, unknown>;
    expect(perms?.["issues"]).toBe("read");
    const steps = job?.["steps"] as Array<Record<string, unknown>>;
    const actionStep = steps.find(
      (s) => s["uses"] === "Soroban-Clear-Sign-Kit/waveforge-action@v1",
    );
    expect(actionStep).toBeDefined();
    const withBlock = actionStep?.["with"] as Record<string, unknown>;
    expect(withBlock?.["mode"]).toBe("pull_request");
  });

  it("parses examples/repo-check.yml with permissions contents: read and uses Soroban-Clear-Sign-Kit/waveforge-action@v1", () => {
    const raw = readFileSync(resolve(examplesDir, "repo-check.yml"), "utf8");
    const wf = parse(raw) as Record<string, unknown>;
    expect(wf).toBeDefined();

    const jobs = wf["jobs"] as Record<string, Record<string, unknown>>;
    const job = jobs["repo-check"];
    expect(job).toBeDefined();

    const perms = (job?.["permissions"] ?? wf["permissions"]) as Record<string, unknown>;
    expect(perms?.["contents"]).toBe("read");

    const steps = job?.["steps"] as Array<Record<string, unknown>>;
    const actionStep = steps.find(
      (s) => s["uses"] === "Soroban-Clear-Sign-Kit/waveforge-action@v1",
    );
    expect(actionStep).toBeDefined();
    const withBlock = actionStep?.["with"] as Record<string, unknown>;
    expect(withBlock?.["mode"]).toBe("repo");
  });
});

describe("issue forms & templates", () => {
  const templatesDir = resolve(import.meta.dirname, "..", ".github", "ISSUE_TEMPLATE");

  it("parses bug.yml with valid GitHub schema", () => {
    const raw = readFileSync(resolve(templatesDir, "bug.yml"), "utf8");
    const bug = parse(raw) as Record<string, unknown>;
    expect(bug["name"]).toBeTruthy();
    expect(bug["description"]).toBeTruthy();
    expect(bug["labels"]).toContain("bug");
    const body = bug["body"] as Array<Record<string, unknown>>;
    const ids = body.map((item) => item["id"]);
    expect(ids).toContain("what-happened");
    expect(ids).toContain("expected-behaviour");
    expect(ids).toContain("steps-to-reproduce");
    expect(ids).toContain("version");
  });

  it("parses feature.yml with required done-when checklist", () => {
    const raw = readFileSync(resolve(templatesDir, "feature.yml"), "utf8");
    const feature = parse(raw) as Record<string, unknown>;
    expect(feature["name"]).toBeTruthy();
    expect(feature["description"]).toBeTruthy();
    expect(feature["labels"]).toContain("enhancement");
    const body = feature["body"] as Array<Record<string, unknown>>;
    const ids = body.map((item) => item["id"]);
    expect(ids).toContain("problem");
    expect(ids).toContain("proposed-solution");
    expect(ids).toContain("done-when");
    expect(ids).toContain("files-to-touch");

    const doneWhen = body.find((item) => item["id"] === "done-when");
    expect(doneWhen).toBeDefined();
    expect(doneWhen?.["type"]).toBe("checkboxes");
    const validations = doneWhen?.["validations"] as Record<string, unknown> | undefined;
    expect(validations?.["required"]).toBe(true);
  });

  it("parses spike.yml with required question, investigate, output", () => {
    const raw = readFileSync(resolve(templatesDir, "spike.yml"), "utf8");
    const spike = parse(raw) as Record<string, unknown>;
    expect(spike["name"]).toBeTruthy();
    expect(spike["description"]).toBeTruthy();
    expect(spike["labels"]).toContain("spike");
    const body = spike["body"] as Array<Record<string, unknown>>;
    const ids = body.map((item) => item["id"]);
    expect(ids).toContain("question-to-answer");
    expect(ids).toContain("what-to-investigate");
    expect(ids).toContain("expected-output");
  });

  it("parses config.yml with blank_issues_enabled: false", () => {
    const raw = readFileSync(resolve(templatesDir, "config.yml"), "utf8");
    const config = parse(raw) as Record<string, unknown>;
    expect(config["blank_issues_enabled"]).toBe(false);
  });

  it("PR template exists and contains required sections", () => {
    const prTemplatePath = resolve(import.meta.dirname, "..", ".github", "pull_request_template.md");
    const raw = readFileSync(prTemplatePath, "utf8");
    expect(raw).toContain("Closes #");
    expect(raw).toContain("Summary");
    expect(raw).toContain("Test Evidence");
    expect(raw).toContain("Checklist");
  });
});

describe("seed issues", () => {
  const docsDir = resolve(import.meta.dirname, "..", "docs");
  const seedDir = resolve(docsDir, "seed-issues");
  const issueNumbers = ["01", "02", "03", "04", "05", "06", "07", "08", "09"];

  it("lists all 9 seed issues and gh issue create commands in docs/seed-issues.md", () => {
    const indexRaw = readFileSync(resolve(docsDir, "seed-issues.md"), "utf8");
    for (const num of issueNumbers) {
      expect(indexRaw).toContain(`docs/seed-issues/${num}.md`);
      expect(indexRaw).toContain(`--body-file docs/seed-issues/${num}.md --label`);
    }
  });

  it("validates all 9 seed issues pass runIssueLint and meet the required complexity mix", async () => {
    let trivialCount = 0;
    let mediumCount = 0;
    let highCount = 0;

    for (const num of issueNumbers) {
      const filePath = resolve(seedDir, `${num}.md`);
      expect(existsSync(filePath)).toBe(true);
      const body = readFileSync(filePath, "utf8");

      expect(body).toContain("## Context");
      expect(body).toContain("## Done when");
      expect(body).toContain("## Files to touch");
      expect(body).toContain("Complexity:");
      expect(body).toContain("Labels:");

      const report = await runIssueLint(body);
      expect(report.score).toBe(100);

      if (body.includes("Complexity: Trivial (100)")) {
        trivialCount++;
      } else if (body.includes("Complexity: Medium (150)")) {
        mediumCount++;
      } else if (body.includes("Complexity: High (200)")) {
        highCount++;
      }
    }

    expect(trivialCount).toBeGreaterThanOrEqual(3);
    expect(mediumCount).toBeGreaterThanOrEqual(3);
    expect(highCount).toBeLessThanOrEqual(3);
    expect(trivialCount + mediumCount + highCount).toBe(9);
  });
});

describe("repository documentation audit", () => {
  const repoRoot = resolve(import.meta.dirname, "..");

  it("README.md documents every input and output from action.yml", () => {
    const action = parse(readFileSync(resolve(repoRoot, "action.yml"), "utf8")) as {
      inputs: Record<string, unknown>;
      outputs: Record<string, unknown>;
    };
    const readme = readFileSync(resolve(repoRoot, "README.md"), "utf8");

    for (const inputName of Object.keys(action.inputs)) {
      expect(readme).toContain(`\`${inputName}\``);
    }
    for (const outputName of Object.keys(action.outputs)) {
      expect(readme).toContain(`\`${outputName}\``);
    }
    expect(readme).toContain("https://github.com/Soroban-Clear-Sign-Kit/waveforge");
  });

  it("CONTRIBUTING.md contains Stellar Wave section and no docs contain local file:// URLs", () => {
    const contributing = readFileSync(resolve(repoRoot, "CONTRIBUTING.md"), "utf8");
    const security = readFileSync(resolve(repoRoot, "SECURITY.md"), "utf8");
    const readme = readFileSync(resolve(repoRoot, "README.md"), "utf8");

    expect(contributing).toContain("Stellar Wave");
    expect(contributing).toContain("drips.network/wave");
    expect(contributing).not.toContain("file://");
    expect(security).not.toContain("file://");
    expect(readme).not.toContain("file://");
  });

  it("WAVEFORGE_VERSION matches pinned waveforge-stellar version in package.json", () => {
    const pkg = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(WAVEFORGE_VERSION).toBe(pkg.dependencies["waveforge-stellar"]);
  });

  it("validates .github/workflows/testnet-e2e.yml schedule, dispatch, and least-privilege permissions", () => {
    const wfPath = resolve(repoRoot, ".github", "workflows", "testnet-e2e.yml");
    expect(existsSync(wfPath)).toBe(true);
    const wf = parse(readFileSync(wfPath, "utf8")) as Record<string, unknown>;
    const on = wf["on"] as Record<string, unknown>;
    expect(on["schedule"]).toBeDefined();
    expect("workflow_dispatch" in on).toBe(true);
    const perms = wf["permissions"] as Record<string, unknown>;
    expect(perms["contents"]).toBe("read");
    expect(readFileSync(wfPath, "utf8")).toContain("WAVEFORGE_LIVE_TESTNET");
  });

  it("verifies docs/MARKETPLACE-CHECKLIST.md exists, is linked from CONTRIBUTING.md, and README images exist", () => {
    expect(existsSync(resolve(repoRoot, "docs", "MARKETPLACE-CHECKLIST.md"))).toBe(true);
    const contributing = readFileSync(resolve(repoRoot, "CONTRIBUTING.md"), "utf8");
    expect(contributing).toContain("docs/MARKETPLACE-CHECKLIST.md");

    const readme = readFileSync(resolve(repoRoot, "README.md"), "utf8");
    const imageMatches = [...readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)];
    expect(imageMatches.length).toBeGreaterThanOrEqual(2);
    for (const match of imageMatches) {
      const assetRel = match[1];
      expect(assetRel).toBeTruthy();
      if (assetRel && !assetRel.startsWith("http")) {
        expect(existsSync(resolve(repoRoot, assetRel))).toBe(true);
      }
    }
  });
});
