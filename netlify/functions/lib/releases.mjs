// The Android build replaces the APK on one rolling GitHub release. Main can
// contain an untested version, so version, notes and APK must come from here.
const repository = 'Zymart/Rejoiner-App';
const releaseUrl = `https://api.github.com/repos/${repository}/releases/tags/latest`;
export const apkUrl = `https://github.com/${repository}/releases/download/latest/DeltaCloner.apk`;

const versionPattern = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;

export function compareVersions(a, b) {
  const stored = String(b).replace(/^v/, '').split('+')[0];
  if (!versionPattern.test(a) || !versionPattern.test(stored)) return NaN;
  const left = a.split('.').map(Number);
  const right = stored.split('.').map(Number);
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

function matchesHeading(notes, version) {
  const heading = notes.split('\n', 1)[0];
  const announced = /^#+\s.*?\bv(\d+\.\d+\.\d+)\b/i.exec(heading)?.[1];
  return !announced || announced === version;
}

export function parseRelease(data) {
  if (data?.tag_name !== 'latest' || data.draft !== false || data.prerelease !== false) return null;
  const version = typeof data.name === 'string' && /^ReLife v(\S+)$/.exec(data.name.trim())?.[1];
  if (!version || !versionPattern.test(version) || !Array.isArray(data.assets)) return null;
  const asset = data.assets.find((item) => item?.name === 'DeltaCloner.apk');
  if (
    asset?.state !== 'uploaded' || asset.browser_download_url !== apkUrl ||
    !Number.isSafeInteger(asset.size) || asset.size <= 0
  ) return null;
  const notes = typeof data.body === 'string' ? data.body.replace(/\r\n?/g, '\n').trim() : '';
  if (!notes || !matchesHeading(notes, version)) return null;
  return { version, notes: notes.slice(0, 3800), url: apkUrl };
}

let cache = null;
let expires = 0;
let pending = null;

async function readRelease() {
  try {
    const response = await fetch(releaseUrl, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'ReLife-Dashboard',
        'cache-control': 'no-cache',
      },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    if (response.ok) return parseRelease(await response.json());
  } catch {
    // Callers can still show saved settings but must not report a fresh check.
  }
  return null;
}

export async function fetchGithubRelease(force = false) {
  if (!force && Date.now() < expires) return cache;
  if (!pending) {
    pending = readRelease().then((release) => {
      cache = release;
      expires = Date.now() + (release ? 180_000 : 15_000);
      pending = null;
      return release;
    });
  }
  return pending;
}

// Owner refresh only prepares a draft. Public clients keep the saved rollout
// and must never receive the notes for another version.
export function liveRelease(config, github) {
  const latestAppVersion = config.latestAppVersion || github?.version || '';
  const sameRelease = latestAppVersion && latestAppVersion === github?.version;
  const savedNotes = config.latestAppVersion && config.updateNotes;
  return { latestAppVersion, updateNotes: savedNotes || (sameRelease ? github.notes : '') };
}

export function releaseError(config, { latestAppVersion, clonerApkUrl, updateNotes }) {
  if (latestAppVersion && !versionPattern.test(latestAppVersion)) {
    return 'Enter the app version as three numbers, for example 1.0.160.';
  }
  if (latestAppVersion && config.latestAppVersion && compareVersions(latestAppVersion, config.latestAppVersion) < 0) {
    return 'The saved version is newer. Refresh before continuing.';
  }
  if (updateNotes && latestAppVersion && !matchesHeading(updateNotes, latestAppVersion)) {
    return 'The release notes refer to a different version. Refresh or edit the notes.';
  }
  if (clonerApkUrl) {
    const parsed = URL.canParse(clonerApkUrl) && new URL(clonerApkUrl);
    if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return 'Use an HTTPS APK download URL.';
    }
  }
  return '';
}

export function releaseForPush(config, github, { version, notes, url } = {}) {
  const requested = typeof version === 'string' ? version.trim() : '';
  const requestedNotes = typeof notes === 'string' ? notes.trim() : '';
  const clonerApkUrl = (typeof url === 'string' && url.trim()) || apkUrl;
  const latestAppVersion = requested || github?.version || config.latestAppVersion;
  if (clonerApkUrl === apkUrl) {
    if (!github) return { error: 'Could not verify the published GitHub APK. Refresh and try again.' };
    if (latestAppVersion !== github.version) {
      return { error: `GitHub now serves v${github.version}. Refresh and review the release before pushing.` };
    }
  }
  if (!latestAppVersion) return { error: 'Choose a release version first.' };
  const sameVersion = latestAppVersion === config.latestAppVersion;
  const updateNotes = requestedNotes || (latestAppVersion === github?.version && github.notes) ||
    (sameVersion && config.updateNotes) || `ReLife v${latestAppVersion} is available.`;
  const release = { latestAppVersion, updateNotes, clonerApkUrl };
  const error = releaseError(config, release);
  return error ? { error } : release;
}
