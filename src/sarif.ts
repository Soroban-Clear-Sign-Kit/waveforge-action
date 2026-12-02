import type { Report } from "waveforge-stellar";
import { parseFileLine } from "./repo-mode.js";

export function buildSarifLog(report: Report) {
  const rules = new Map<string, { id: string; shortDescription: { text: string }; defaultConfiguration: { level: "error" | "warning" } }>();
  const results = report.results
    .filter((r) => r.status === "fail" || r.status === "warn")
    .map((r) => {
      const level: "error" | "warning" = r.status === "fail" ? "error" : "warning";
      if (!rules.has(r.id)) {
        rules.set(r.id, { id: r.id, shortDescription: { text: r.title }, defaultConfiguration: { level } });
      }
      const locations = (r.evidence ?? [])
        .map((ev) => parseFileLine(ev))
        .filter((p): p is { file: string; line: number } => Boolean(p))
        .map((p) => ({
          physicalLocation: {
            artifactLocation: { uri: p.file.replace(/^\.\//, "") },
            region: { startLine: p.line },
          },
        }));
      return {
        ruleId: r.id,
        level,
        message: { text: r.message },
        ...(locations.length > 0 ? { locations } : {}),
      };
    });

  return {
    $schema: "https://schemastore.org",
    version: "2.1.0",
    runs: [{
      tool: { driver: { name: "waveforge-action", informationUri: "https://github.com", rules: [...rules.values()] } },
      results,
    }],
  };
}

export function formatSarif(report: Report): string {
  return JSON.stringify(buildSarifLog(report), null, 2) + "\n";
}
