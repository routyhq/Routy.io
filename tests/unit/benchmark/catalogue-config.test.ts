import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogueBenchConfig } from "../../../benchmarks/lib/catalogue-config.js";
import { loadCatalogue } from "../../../src/cloud/catalogue.js";
import { loadPriceSheet } from "../../../src/config/price-sheet.js";

// GW-9: a named model is only replaced when both models have measured quality, so the catalogue's
// models must be measurable by the benchmark, under the ids cloud mode looks scores up by.

const catalogue = loadCatalogue(loadPriceSheet("config/price-sheet.json"));
const config = catalogueBenchConfig(catalogue, JSON.parse(readFileSync("config/routing.json", "utf8")));

describe("catalogueBenchConfig", () => {
  it("lists every enabled catalogue model under its own id, at the catalogue's price", () => {
    expect(config.models.models.map((m) => m.id)).toEqual(catalogue.enabled().map((e) => e.id));
    for (const m of config.models.models) expect(m.pricing, m.id).toEqual(catalogue.pricingOf(catalogue.find(m.id)!));
  });

  it("has the provider of every model, with the name of its key variable and never a key", () => {
    const providers = new Map(config.providers.providers.map((p) => [p.id, p]));
    for (const m of config.models.models) expect(providers.has(m.providerId), m.id).toBe(true);
    expect(providers.get("anthropic")).toMatchObject({ kind: "anthropic", apiKeyEnv: "ANTHROPIC_API_KEY" });
    expect(providers.get("openai")).toMatchObject({ kind: "openai-compatible", maxTokensField: "max_completion_tokens" });
  });

  it("routes among the catalogue's models only, by their tiers", () => {
    expect(config.routing.safeDefaultModel).toBeUndefined();
    expect(Object.keys(config.routing.models)).toEqual(catalogue.enabled().map((e) => e.id));
    expect(config.routing.models["claude-opus-5-5"]!.tier).toBe("large");
  });
});
