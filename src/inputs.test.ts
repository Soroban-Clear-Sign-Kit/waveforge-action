import { describe, it, expect, vi, beforeEach } from "vitest";
import * as core from "@actions/core";
import { readInputs } from "./inputs.js";

vi.mock("@actions/core", () => ({
  getInput: vi.fn(),
  getBooleanInput: vi.fn(),
  setFailed: vi.fn(),
  setSecret: vi.fn(),
  info: vi.fn(),
}));

describe("readInputs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads defaults when inputs are empty", () => {
    vi.mocked(core.getInput).mockReturnValue("");

    const inputs = readInputs();

    expect(inputs).toEqual({
      mode: "issue",
      minScore: 70,
      network: "testnet",
      rpcUrl: undefined,
      offline: false,
      comment: true,
      dryRun: false,
      failOnLowScore: false,
      failOnWarn: false,
      labelBelowScore: "",
      skipLabels: [],
      githubToken: "",
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it("fails with invalid mode", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "mode") return "invalid-mode";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Invalid mode: "invalid-mode". Must be "issue", "repo", or "pull_request".',
    );
  });

  it("accepts pull_request mode and dry-run input", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "mode") return "pull_request";
      if (name === "dry-run") return "true";
      return "";
    });
    vi.mocked(core.getBooleanInput).mockImplementation((name) => name === "dry-run");

    const inputs = readInputs();

    expect(inputs).not.toBeNull();
    expect(inputs?.mode).toBe("pull_request");
    expect(inputs?.dryRun).toBe(true);
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it("fails with min-score below 0", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "min-score") return "-5";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Invalid min-score: "-5". Must be an integer between 0 and 100.',
    );
  });

  it("fails with min-score above 100", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "min-score") return "105";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Invalid min-score: "105". Must be an integer between 0 and 100.',
    );
  });

  it("fails with non-numeric min-score", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "min-score") return "high";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Invalid min-score: "high". Must be an integer between 0 and 100.',
    );
  });

  it("fails with invalid network enum", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "network") return "devnet";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Invalid network: "devnet". Must be "testnet" or "mainnet".',
    );
  });

  it("fails when mainnet is specified without rpc-url", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "network") return "mainnet";
      if (name === "rpc-url") return "";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Network "mainnet" requires an explicit "rpc-url" input.',
    );
  });

  it("succeeds when mainnet is specified with rpc-url", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "network") return "mainnet";
      if (name === "rpc-url") return "https://soroban-mainnet.example.com";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).not.toBeNull();
    expect(inputs?.network).toBe("mainnet");
    expect(inputs?.rpcUrl).toBe("https://soroban-mainnet.example.com");
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it("allows mainnet without rpc-url when offline is true", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "network") return "mainnet";
      if (name === "offline") return "true";
      return "";
    });
    vi.mocked(core.getBooleanInput).mockImplementation((name) => name === "offline");

    const inputs = readInputs();

    expect(inputs).not.toBeNull();
    expect(inputs?.network).toBe("mainnet");
    expect(inputs?.offline).toBe(true);
    expect(inputs?.rpcUrl).toBeUndefined();
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it("fails when rpc-url is not a valid URL", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "rpc-url") return "not-a-url";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Invalid rpc-url: "not-a-url". Must be a valid http(s) URL.',
    );
  });

  it("fails when rpc-url uses a non-http(s) protocol", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "rpc-url") return "ftp://soroban.example.com";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).toBeNull();
    expect(core.setFailed).toHaveBeenCalledWith(
      'Invalid rpc-url: "ftp://soroban.example.com". Must use http:// or https:// protocol.',
    );
  });

  it("masks github-token when provided", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "github-token") return "ghp_secret_token_value";
      return "";
    });

    const inputs = readInputs();

    expect(inputs).not.toBeNull();
    expect(inputs?.githubToken).toBe("ghp_secret_token_value");
    expect(core.setSecret).toHaveBeenCalledWith("ghp_secret_token_value");
  });

  it("parses custom valid boolean and string inputs", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "mode") return "repo";
      if (name === "min-score") return "85";
      if (name === "offline") return "true";
      if (name === "comment") return "false";
      if (name === "fail-on-low-score") return "true";
      return "";
    });
    vi.mocked(core.getBooleanInput).mockImplementation((name) => {
      if (name === "offline") return true;
      if (name === "comment") return false;
      if (name === "fail-on-low-score") return true;
      return false;
    });

    const inputs = readInputs();

    expect(inputs).toEqual({
      mode: "repo",
      minScore: 85,
      network: "testnet",
      rpcUrl: undefined,
      offline: true,
      comment: false,
      dryRun: false,
      failOnLowScore: true,
      failOnWarn: false,
      labelBelowScore: "",
      skipLabels: [],
      githubToken: "",
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it("parses fail-on-warn and label-below-score inputs", () => {
    vi.mocked(core.getInput).mockImplementation((name) => {
      if (name === "fail-on-warn") return "true";
      if (name === "label-below-score") return "  needs-detail  ";
      return "";
    });
    vi.mocked(core.getBooleanInput).mockImplementation((name) => name === "fail-on-warn");

    const inputs = readInputs();

    expect(inputs).not.toBeNull();
    expect(inputs?.failOnWarn).toBe(true);
    expect(inputs?.labelBelowScore).toBe("needs-detail");
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  it("fuzz: rejects arbitrary invalid min-score values without throwing", () => {
    const invalidValues = [
      "-1",
      "-999",
      "101",
      "999999",
      "70.5",
      "NaN",
      "Infinity",
      "-Infinity",
      "0x10",
      "abc",
      "1e3",
      " ",
    ];

    for (const bad of invalidValues) {
      vi.clearAllMocks();
      vi.mocked(core.getInput).mockImplementation((name) =>
        name === "min-score" ? bad : "",
      );
      const result = readInputs();
      if (bad === "0x10" || bad === " ") {
        // Number("0x10") === 16, Number(" ") === 0 -> valid integers in [0, 100]
        expect(result).not.toBeNull();
      } else {
        expect(result).toBeNull();
        expect(core.setFailed).toHaveBeenCalledTimes(1);
      }
    }
  });
});


describe("skip-labels input parsing (#16)", () => {
  it("parses comma-separated skip-labels with trimming and lowercasing", () => {
    vi.mocked(core.getInput).mockImplementation((name: string) => {
      if (name === "skip-labels") return " WontFix, duplicate , , Skip-Lint ";
      return "";
    });
    const parsed = readInputs();
    expect(parsed).not.toBeNull();
    expect(parsed?.skipLabels).toEqual(["wontfix", "duplicate", "skip-lint"]);
  });

  it("defaults skipLabels to an empty array when unset", () => {
    vi.mocked(core.getInput).mockReturnValue("");
    const parsed = readInputs();
    expect(parsed).not.toBeNull();
    expect(parsed?.skipLabels).toEqual([]);
  });
});
