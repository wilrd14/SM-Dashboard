import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// No cache on purpose: every page with data is rendered per request, so R2, KV, a queue or a tag
// cache would have nothing to store, and no user data can end up in a shared one.
export default defineCloudflareConfig();
