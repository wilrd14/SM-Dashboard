import { getEnv } from '@/shared/config/env';

import { linkedinProvider } from './linkedin';
import { mockProvider } from './mock';
import type { Platform, SocialProvider } from './types';
import { youtubeProvider } from './youtube';
import { facebookProvider, instagramProvider } from './meta';

const providers = new Map<Platform, SocialProvider>([
  ['youtube', youtubeProvider],
  ['instagram', instagramProvider],
  ['facebook', facebookProvider],
  ['linkedin', linkedinProvider],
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
