import {
  fetchGithubLatestAppVersion,
  fetchGithubLatestReleaseNotes,
  getGlobalConfig,
  getLicenseStore,
} from './lib/store.mjs';
import { json } from './lib/http.mjs';
import { publicConfig } from './lib/roles.mjs';

export default async () => {
  const store = getLicenseStore();
  const [config, githubLatestVersion, githubLatestNotes] = await Promise.all([
    getGlobalConfig(store),
    fetchGithubLatestAppVersion(),
    fetchGithubLatestReleaseNotes(),
  ]);
  return json({
    ...publicConfig(config),
    githubLatestVersion,
    githubLatestNotes,
    latestAppVersion: config.latestAppVersion || githubLatestVersion,
    updateNotes: config.updateNotes || githubLatestNotes,
  });
};
