import { type Catalogue } from "../../src/cloud/catalogue.js";
import { PROVIDER_PRESETS } from "../../src/cloud/provider-presets.js";
import { modelsFileSchema } from "../../src/core/models/model.types.js";
import { providersFileSchema } from "../../src/config/providers.js";
import { routingConfigSchema, type RoutingConfigInput } from "../../src/core/routing/routing.config.js";

/** The environment variable a preset's key is read from, e.g. DEEPINFRA_API_KEY. */
export const apiKeyEnvOf = (provider: string): string => `${provider.toUpperCase().replaceAll("-", "_")}_API_KEY`;

/**
 * The Routy Cloud catalogue as the three config files of a self-hosted gateway. The benchmark
 * needs /v1/routing/*, which cloud mode doesn't serve. Model ids are the catalogue's, so the
 * scores it writes are the ones cloud mode looks up.
 */
export function catalogueBenchConfig(catalogue: Catalogue, routing: RoutingConfigInput) {
  const entries = catalogue.enabled();
  const { safeDefaultModel: _selfhosted, ...base } = routing;
  return {
    models: modelsFileSchema.parse({ models: entries.map((e) => catalogue.toModelConfig(e, e.provider)) }),
    providers: providersFileSchema.parse({
      providers: [...new Set(entries.map((e) => e.provider))].map((id) => {
        const { kind, baseUrl, maxTokensField } = PROVIDER_PRESETS[id];
        return { id, kind: kind === "anthropic" ? kind : "openai-compatible", baseUrl, apiKeyEnv: apiKeyEnvOf(id), ...(maxTokensField ? { maxTokensField } : {}) };
      }),
    }),
    routing: routingConfigSchema.parse({ ...base, models: Object.fromEntries(entries.map((e) => [e.id, { tier: e.routing.tier }])) }),
  };
}
