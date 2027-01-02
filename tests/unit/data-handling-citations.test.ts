import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// docs/DATA_HANDLING.md promises that every claim cites the code behind it (#174). Line numbers
// went stale unnoticed whenever a cited file changed, so citations name symbols, checked here.

const doc = readFileSync("docs/DATA_HANDLING.md", "utf8");
const FILE = String.raw`((?:src|scripts|tests|config|docs)\/[\w./-]+\.(?:tsx?|json|sh|md)|docker-compose\.yml|Dockerfile)`;
const files = [...new Set([...doc.matchAll(new RegExp("`" + FILE + "`", "g"))].map((m) => m[1]!))];
/** `file` (`symbol`) or `file`, `symbol` or `symbol` in `file` */
const symbols = [
  ...[...doc.matchAll(new RegExp("`" + FILE + "`(?: \\(|, )`([^`]+)`", "g"))].map((m) => [m[1]!, m[2]!] as const),
  ...[...doc.matchAll(new RegExp("`([^`]+)` in `" + FILE + "`", "g"))].map((m) => [m[2]!, m[1]!] as const),
].filter(([, symbol]) => !new RegExp(`^${FILE}$`).test(symbol));

describe("docs/DATA_HANDLING.md citations", () => {
  it("cite no line numbers", () => {
    expect(doc.match(/`[^`\s]*(?:\.\w+|Dockerfile)?:\d+[^`]*`/g) ?? []).toEqual([]);
  });

  it("cite files that exist", () => {
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((f) => !existsSync(f))).toEqual([]);
  });

  it("cite symbols that are in the file", () => {
    expect(symbols.length).toBeGreaterThan(20);
    // "Class.method" is cited as such; the file has the last part.
    expect(symbols.filter(([file, symbol]) => !readFileSync(file, "utf8").includes(symbol.split(".").at(-1)!))).toEqual([]);
  });
});
