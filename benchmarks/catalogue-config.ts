/**
 * Write the config files that let `pnpm bench` measure Routy Cloud's catalogue models
 * (docs/BENCHMARKING.md, "Scores for Routy Cloud"). Calls no provider.
 *
 *   pnpm bench:catalogue-config <empty or new directory>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadCatalogue } from "../src/cloud/catalogue.js";
import { CLOUD_QUALITY_SCORES_PATH, DEFAULT_ROUTING_CONFIG_PATH } from "../src/config/env.js";
import { loadPriceSheet } from "../src/config/price-sheet.js";
import type { RoutingConfigInput } from "../src/core/routing/routing.config.js";
import { catalogueBenchConfig } from "./lib/catalogue-config.js";

const [dir, ...rest] = process.argv.slice(2);
if (!dir || rest.length > 0) {
  console.error("Usage: pnpm bench:catalogue-config <directory>");
  process.exit(1);
}
const out = resolve(dir);
const config = catalogueBenchConfig(loadCatalogue(loadPriceSheet()), JSON.parse(readFileSync(DEFAULT_ROUTING_CONFIG_PATH, "utf8")) as RoutingConfigInput);
mkdirSync(out, { recursive: true });
// wx: never overwrite a file, such as config/models.json.
for (const [name, content] of Object.entries(config)) writeFileSync(join(out, `${name}.json`), `${JSON.stringify(content, null, 2)}\n`, { flag: "wx" });
console.log(`Wrote ${config.models.models.length} models to ${out}. Set these for the gateway and for pnpm bench:

MODELS_CONFIG_PATH=${join(out, "models.json")}
PROVIDERS_CONFIG_PATH=${join(out, "providers.json")}
ROUTING_CONFIG_PATH=${join(out, "routing.json")}
QUALITY_SCORES_PATH=${CLOUD_QUALITY_SCORES_PATH}

Keys, for the providers you measure: ${config.providers.providers.map((p) => p.apiKeyEnv).join(", ")}`);
