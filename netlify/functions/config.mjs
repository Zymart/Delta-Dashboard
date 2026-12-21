import { fetchGithubLatestAppVersion, getGlobalConfig, getLicenseStore } from './lib/store.mjs';
import { json } from './lib/http.mjs';

export default async () => {
  const store = getLicenseStore();
  const [config, githubLatestVersion] = await Promise.all([
    getGlobalConfig(store),
    fetchGithubLatestAppVersion(),
  ]);
  return json({
    ...config,
    githubLatestVersion,
    latestAppVersion: config.latestAppVersion || githubLatestVersion,
  });
};
