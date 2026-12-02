import { describe, expect, it } from "vitest";
import type { Report } from "waveforge-stellar";
import { buildSarifLog, formatSarif } from "./sarif.js";

describe("sarif", () => {
  const rep: Report = {
    kind: "repo", target: "/w", generatedAt: "2026-01-01T00:00:00Z", score: 65,
    results: [
      { id: "R1", title: "Pass", status: "pass", message: "ok", evidence: ["a.rs:1"] },
      { id: "R2", title: "Fail", status: "fail", message: "bad", evidence: ["Cargo.toml:18", "note"] },
      { id: "R3", title: "Warn", status: "warn", message: "meh", evidence: [] },
    ],
    meta: { suggestedComplexity: "Medium (150)" },
  };
  it("builds valid SARIF 2.1.0", () => {
    const log = buildSarifLog(rep);
    expect(log.version).toBe("2.1.0");
    expect(log.runs[0]!.results).toHaveLength(2);
    expect(log.runs[0]!.results[0]!.locations?.[0]!.physicalLocation.region.startLine).toBe(18);
    expect(JSON.parse(formatSarif(rep)).version).toBe("2.1.0");
  });
});
