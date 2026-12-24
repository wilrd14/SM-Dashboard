import { getEnv } from '@/shared/config/env';

import { linkedinProvider } from './linkedin';
import { facebookProvider, instagramProvider } from './meta';
import { mockProvider } from './mock';
import { tiktokProvider } from './tiktok';
import type { Platform, SocialProvider } from './types';
import { xProvider } from './x';
import { youtubeProvider } from './youtube';

const providers = new Map<Platform, SocialProvider>([
  ['youtube', youtubeProvider],
  ['instagram', instagramProvider],
  ['facebook', facebookProvider],
  ['linkedin', linkedinProvider],
  ['tiktok', tiktokProvider],
  ['x', xProvider],
]);

function registerMock(): void {
  if (getEnv().ENABLE_MOCK_PROVIDER === 'true') {
    providers.set('mock', mockProvider);
  } else {
    providers.delete('mock');
  }
}

/** Returns the adapter for a platform, or undefined when it is not registered. */
export function getProvider(platform: Platform): SocialProvider | undefined {
  registerMock();
  return providers.get(platform);
}

/** Lists registered adapters. `mock` is included only when ENABLE_MOCK_PROVIDER=true. */
export function listProviders(): SocialProvider[] {
  registerMock();
  return [...providers.values()];
}
