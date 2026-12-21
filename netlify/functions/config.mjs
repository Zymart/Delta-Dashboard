import { getGlobalConfig, getLicenseStore } from './lib/store.mjs';
import { json } from './lib/http.mjs';

export default async () => {
  const store = getLicenseStore();
  const config = await getGlobalConfig(store);
  return json(config);
};
