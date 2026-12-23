import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import staticAssetsIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';

// Only the page shells prerendered at build time are cached, read-only and without user data.
// The app has no `use cache` and no timed revalidation, so it needs no R2, KV, queue or tag cache.
export default defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache });
