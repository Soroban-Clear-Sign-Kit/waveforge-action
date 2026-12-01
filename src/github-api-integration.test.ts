import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MARKER } from "./issue-mode.js";

const repoRoot = resolve(import.meta.dirname, "..");
const distEntry = resolve(repoRoot, "dist", "index.js");
const issueEventFixture = resolve(repoRoot, "examples", "events", "issue-opened.json");

interface StoredComment {
  id: number;
  body: string;
}

interface RecordedRequest {
  method: string;
  url: string;
  authorization?: string;
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

describe("GitHub REST API HTTP integration (dist/index.js)", () => {
  let server: Server;
  let baseUrl: string;
  let comments: StoredComment[];
  let requests: RecordedRequest[];
  let forceStatus: number | null;
  let nextCommentId: number;
  let tempDir: string;

  beforeEach(async () => {
    comments = [];
    requests = [];
    forceStatus = null;
    nextCommentId = 1000;
    tempDir = mkdtempSync(join(tmpdir(), "waveforge-http-e2e-"));

    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      void (async () => {
        const method = req.method ?? "GET";
        const url = req.url ?? "/";
        requests.push({
          method,
          url,
          authorization: req.headers.authorization,
        });

        res.setHeader("Content-Type", "application/json");

        if (forceStatus !== null) {
          res.statusCode = forceStatus;
          res.end(JSON.stringify({ message: "Simulated API error" }));
          return;
        }

        const parsedUrl = new URL(url, "http://127.0.0.1");
        const pathname = parsedUrl.pathname;

        // GET /repos/:owner/:repo/issues/:number/comments
        if (method === "GET" && /\/repos\/[^/]+\/[^/]+\/issues\/\d+\/comments$/.test(pathname)) {
          const page = Number(parsedUrl.searchParams.get("page") ?? "1");
          const perPage = Number(parsedUrl.searchParams.get("per_page") ?? "100");
          const start = (page - 1) * perPage;
          const slice = comments.slice(start, start + perPage);
          res.statusCode = 200;
          res.end(JSON.stringify(slice));
          return;
        }

        // POST /repos/:owner/:repo/issues/:number/comments
        if (method === "POST" && /\/repos\/[^/]+\/[^/]+\/issues\/\d+\/comments$/.test(pathname)) {
          const bodyRaw = await readRequestBody(req);
          const payload = JSON.parse(bodyRaw) as { body: string };
          const created: StoredComment = {
            id: nextCommentId++,
            body: payload.body,
          };
          comments.push(created);
          res.statusCode = 201;
          res.end(JSON.stringify(created));
          return;
        }

        // PATCH /repos/:owner/:repo/issues/comments/:comment_id
        const patchMatch = /\/repos\/[^/]+\/[^/]+\/issues\/comments\/(\d+)$/.exec(pathname);
        if (method === "PATCH" && patchMatch && patchMatch[1]) {
          const commentId = Number(patchMatch[1]);
          const bodyRaw = await readRequestBody(req);
          const payload = JSON.parse(bodyRaw) as { body: string };
          const existing = comments.find((c) => c.id === commentId);
          if (!existing) {
            res.statusCode = 404;
            res.end(JSON.stringify({ message: "Not Found" }));
            return;
          }
          existing.body = payload.body;
          res.statusCode = 200;
          res.end(JSON.stringify(existing));
          return;
        }

        // GET /repos/:owner/:repo/issues/:number (for pull_request mode)
        const issueMatch = /\/repos\/[^/]+\/[^/]+\/issues\/(\d+)$/.exec(pathname);
        if (method === "GET" && issueMatch && issueMatch[1]) {
          const fixture = JSON.parse(readFileSync(issueEventFixture, "utf8")) as {
            issue: { number: number; title: string; body: string };
          };
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              number: Number(issueMatch[1]),
              title: fixture.issue.title,
              body: fixture.issue.body,
            }),
          );
          return;
        }

        res.statusCode = 404;
        res.end(JSON.stringify({ message: `Unhandled route: ${method} ${pathname}` }));
      })();
    });

    await new Promise<void>((resolveListen) => {
      server.listen(0, "127.0.0.1", () => resolveListen());
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Failed to bind ephemeral HTTP server");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolveClose, rejectClose) => {
      server.close((err) => (err ? rejectClose(err) : resolveClose()));
    });
    rmSync(tempDir, { recursive: true, force: true });
  });

  async function runDist(extraEnv: Record<string, string>) {
    const summaryPath = join(tempDir, "summary.md");
    const outputPath = join(tempDir, "output.txt");
    writeFileSync(summaryPath, "", "utf8");
    writeFileSync(outputPath, "", "utf8");

    const { status, stdout, stderr } = await new Promise<{
      status: number | null;
      stdout: string;
      stderr: string;
    }>((resolveRun, rejectRun) => {
      const child = spawn(process.execPath, [distEntry], {
        cwd: repoRoot,
        env: {
          ...process.env,
          GITHUB_API_URL: baseUrl,
          GITHUB_REPOSITORY: "Soroban-Clear-Sign-Kit/waveforge-action",
          GITHUB_EVENT_PATH: issueEventFixture,
          GITHUB_STEP_SUMMARY: summaryPath,
          GITHUB_OUTPUT: outputPath,
          ...extraEnv,
        },
      });
      let out = "";
      let err = "";
      child.stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        err += chunk.toString("utf8");
      });
      child.on("error", rejectRun);
      child.on("close", (code) => {
        resolveRun({ status: code, stdout: out, stderr: err });
      });
    });

    return {
      status,
      stdout,
      stderr,
      summary: readFileSync(summaryPath, "utf8"),
      outputs: readFileSync(outputPath, "utf8"),
    };
  }

  it("creates a sticky comment on first run, updates via PATCH on second run, and masks token", async () => {
    const secretToken = "ghp_e2e_super_secret_token_4242";

    const first = await runDist({
      INPUT_MODE: "issue",
      INPUT_COMMENT: "true",
      "INPUT_GITHUB-TOKEN": secretToken,
    });

    expect(first.status).toBe(0);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain(MARKER);
    expect(requests.some((r) => r.method === "POST")).toBe(true);
    expect(requests.some((r) => r.authorization?.includes(secretToken))).toBe(true);
    expect(first.stdout).toContain(`::add-mask::${secretToken}`);
    expect(first.stderr).not.toContain(secretToken);

    const second = await runDist({
      INPUT_MODE: "issue",
      INPUT_COMMENT: "true",
      "INPUT_GITHUB-TOKEN": secretToken,
    });

    expect(second.status).toBe(0);
    expect(comments).toHaveLength(1);
    expect(requests.some((r) => r.method === "PATCH")).toBe(true);
  });

  it("paginates to page 2 over HTTP when first 100 comments lack the marker", async () => {
    for (let i = 1; i <= 100; i++) {
      comments.push({ id: i, body: `Regular comment #${i}` });
    }
    comments.push({ id: 555, body: `${MARKER}\nPrevious waveforge report` });

    const res = await runDist({
      INPUT_MODE: "issue",
      INPUT_COMMENT: "true",
      "INPUT_GITHUB-TOKEN": "ghp_page_test_token",
    });

    expect(res.status).toBe(0);
    expect(requests.some((r) => r.url.includes("page=2"))).toBe(true);
    expect(requests.some((r) => r.method === "PATCH" && r.url.endsWith("/comments/555"))).toBe(true);
    expect(comments).toHaveLength(101);
  });

  it("fails cleanly with actionable 403 guidance when GitHub API rejects comment write", async () => {
    forceStatus = 403;

    const res = await runDist({
      INPUT_MODE: "issue",
      INPUT_COMMENT: "true",
      "INPUT_GITHUB-TOKEN": "ghp_readonly_token",
    });

    expect(res.status).toBe(1);
    expect(res.stdout).toContain("403 Forbidden");
    expect(res.stdout).toContain("permissions: issues: write");
  });

  it("runs pull_request mode over HTTP to fetch and lint the linked issue", async () => {
    const prEventPath = join(tempDir, "pr-opened.json");
    writeFileSync(
      prEventPath,
      JSON.stringify({
        action: "opened",
        pull_request: {
          number: 77,
          title: "feat: implement multi-signer escrow",
          body: "## Summary\nImplements escrow quorum.\n\nCloses #12\n",
        },
      }),
      "utf8",
    );

    const res = await runDist({
      GITHUB_EVENT_PATH: prEventPath,
      INPUT_MODE: "pull_request",
      "INPUT_GITHUB-TOKEN": "ghp_pr_test_token",
    });

    expect(res.status).toBe(0);
    expect(requests.some((r) => r.method === "GET" && r.url.endsWith("/issues/12"))).toBe(true);
    expect(res.summary).toContain("## WaveForge Issue Report");
    expect(res.outputs).toContain("score");
  });
});
