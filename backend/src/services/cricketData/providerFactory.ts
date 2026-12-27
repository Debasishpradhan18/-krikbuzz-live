import { env } from '../../config/env.js';
import { ApishCricketProvider } from './apishCricketProvider.js';
import { CricketDataOrgProvider } from './cricketDataOrgProvider.js';
import { SportmonksProvider } from './sportmonksProvider.js';
import { CricketDataProvider } from './types.js';

export function resolveConfiguredProviders(): CricketDataProvider[] {
  const mode = env.CRICKET_API_PROVIDER;
  if (mode === 'none') {
    return [];
  }

  const cricketData = new CricketDataOrgProvider(env.CRICKET_API_KEY);
  const apish = new ApishCricketProvider(env.APISH_API_KEY);
  const sportmonks = new SportmonksProvider(env.SPORTMONKS_API_TOKEN);

  let ordered: CricketDataProvider[];
  if (mode === 'apish') {
    ordered = [apish, cricketData, sportmonks];
  } else if (mode === 'sportmonks') {
    ordered = [sportmonks, apish, cricketData];
  } else {
    // 'cricketdata' or 'auto': prefer configured primary, fall back to API.SH / Sportmonks seamlessly
    ordered = [cricketData, apish, sportmonks];
  }

  return ordered.filter((p) => p.isConfigured());
}

export function resolveConfiguredProvider(): CricketDataProvider | null {
  return resolveConfiguredProviders()[0] ?? null;
}
