import { demoEwayProvider } from "@/lib/eway/demo-provider";
import type { EwayProvider } from "@/lib/eway/types";
import { ServiceError } from "@/lib/errors";

/**
 * Provider registry. A future authorised GSP adapter can be registered here
 * without changing the invoice or billing modules.
 */
const providers: Record<string, EwayProvider> = {
  demo: demoEwayProvider,
};

export function getEwayProvider(mode = process.env.EWAY_MODE || "demo"): EwayProvider {
  const provider = providers[mode];
  if (!provider) {
    throw new ServiceError(
      `E-Way Bill mode "${mode}" is not configured. Only demonstration mode is available in this release.`,
      400,
    );
  }
  return provider;
}
