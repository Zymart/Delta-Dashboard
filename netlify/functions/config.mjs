import { getGlobalConfig, getLicenseStore } from './lib/store.mjs';
import { fetchGithubRelease, liveRelease } from './lib/releases.mjs';
import { json } from './lib/http.mjs';
import { publicConfig } from './lib/roles.mjs';

export default async () => {
  const store = getLicenseStore();
  const [config, github] = await Promise.all([getGlobalConfig(store), fetchGithubRelease()]);
  return json({
    ...publicConfig(config),
    githubLatestVersion: github?.version || '',
    githubLatestNotes: github?.notes || '',
    ...liveRelease(config, github),
  });
};
