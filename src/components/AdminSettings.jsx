import { useState } from 'react';
import { Rocket, Trash2 } from 'lucide-react';
import {
  Field,
  Toggle,
  card,
  empty,
  field,
  heading,
  muted,
  primary,
  row,
  secondary,
  toolbar,
} from './AdminControls.jsx';

function Owners({ data, post }) {
  async function add(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const discordId = new FormData(form).get('discordId');
    if (!window.confirm('Give full owner access to Discord ID ' + discordId + '?')) return;
    if (await post({ action: 'manageOwners', subAction: 'add', discordId }, 'Co-owner added.')) form.reset();
  }

  return (
    <section className={card}>
      <h3 className={heading}>Owners</h3>
      <div className={row}>
        {data.rootOwnerIds?.map((id) => (
          <code className="text-sm" key={id}>
            {id}
          </code>
        ))}
        {data.config?.extraOwnerDiscordIds?.map((id) => (
          <span key={id} className={row + ' rounded-lg bg-white/5 pl-3 text-sm'}>
            <code>{id}</code>
            <button
              className={secondary}
              aria-label={'Remove co-owner ' + id}
              onClick={() =>
                window.confirm('Remove owner access for ' + id + '?') &&
                post({ action: 'manageOwners', subAction: 'remove', discordId: id }, 'Co-owner removed.')
              }
            >
              <Trash2 size={14} />
            </button>
          </span>
        ))}
      </div>
      <form className={row + ' admin-actions'} onSubmit={add}>
        <input
          className={field + ' max-w-xs'}
          name="discordId"
          placeholder="Discord user ID"
          required
          aria-label="Discord user ID"
          inputMode="numeric"
          pattern="[0-9]{15,25}"
        />
        <button className={secondary}>Add co-owner</button>
      </form>
    </section>
  );
}

export function SiteSettings({ data, post }) {
  const c = data.config || {};
  function save(e) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const patch = Object.fromEntries(values);
    for (const key of [
      'maintenanceMode',
      'storeOpen',
      'registrationsOpen',
      'appKillSwitch',
      'appAllowCustomScripts',
    ]) {
      patch[key] = values.has(key);
    }
    post({ ...patch, action: 'updateOwnerControl' }, 'Settings saved.');
  }
  return (
    <>
      <form className="space-y-4" onSubmit={save}>
        <div className="grid gap-4 lg:grid-cols-2">
          <section className={card}>
            <h3 className={heading}>Website</h3>
            <div className="divide-y divide-white/10">
              <Toggle label="Accept orders" name="storeOpen" defaultChecked={c.storeOpen !== false} />
              <Toggle
                label="Allow registrations"
                name="registrationsOpen"
                defaultChecked={c.registrationsOpen !== false}
              />
              <Toggle label="Maintenance mode" name="maintenanceMode" defaultChecked={c.maintenanceMode} />
            </div>
            <Field
              label="Maintenance message"
              name="maintenanceMessage"
              defaultValue={c.maintenanceMessage}
              maxLength={300}
            />
            <Field label="Announcement" name="announcement" defaultValue={c.announcement} maxLength={300} />
            <Field
              label="Discord support invite"
              name="supportDiscordUrl"
              type="url"
              pattern="https://.+"
              placeholder="https://discord.gg/"
              defaultValue={c.supportDiscordUrl}
              maxLength={200}
            />
          </section>
          <section className={card}>
            <h3 className={heading}>ReLife app</h3>
            <div className="divide-y divide-white/10">
              <Toggle
                name="appAllowCustomScripts"
                label="Allow custom scripts"
                defaultChecked={c.appAllowCustomScripts !== false}
              />
              <Toggle
                name="appKillSwitch"
                label="Pause non-owner sessions"
                defaultChecked={c.appKillSwitch}
              />
            </div>
            <Field
              label="Pause message"
              name="appKillMessage"
              defaultValue={c.appKillMessage}
              maxLength={300}
            />
            <Field
              label="In-app announcement"
              name="appBroadcastBanner"
              defaultValue={c.appBroadcastBanner}
              maxLength={240}
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field
                label="Max clones"
                name="appGlobalMaxClones"
                type="number"
                min="1"
                max="9"
                required
                defaultValue={c.appGlobalMaxClones ?? 9}
              />
              <Field
                label="Rejoin (sec)"
                name="appRejoinIntervalSec"
                type="number"
                min="5"
                max="120"
                required
                defaultValue={c.appRejoinIntervalSec ?? 15}
              />
              <Field
                label="Freeze (sec)"
                name="appFreezeTimeoutSec"
                type="number"
                min="15"
                max="300"
                required
                defaultValue={c.appFreezeTimeoutSec ?? 45}
              />
            </div>
          </section>
        </div>
        <button className={primary}>Save settings</button>
      </form>
      {data.isRootOwner && <Owners data={data} post={post} />}
    </>
  );
}

export function AppUpdates({ data, post }) {
  const c = data.config || {};
  const github = data.githubLatestVersion;
  const published = {
    version: github,
    notes: data.githubLatestNotes,
    url: data.githubApkUrl,
  };
  const saved = {
    version: c.latestAppVersion || '',
    notes: c.updateNotes || (c.latestAppVersion === github && data.githubLatestNotes) || '',
    url: c.clonerApkUrl || '',
  };
  // Refresh the three fields together. A manual edit belongs to its version
  // until the owner explicitly chooses to replace it with the GitHub release.
  const [edits, setEdits] = useState(null);
  const [usePublished, setUsePublished] = useState(false);
  const showPublished = data.canLoadGithubRelease &&
    (data.hasNewerGithubVersion || data.refreshRelease || usePublished);
  const release = edits || (showPublished ? published : saved);
  const { version, notes, url } = release;
  const matchesPublished = version === github && notes === published.notes && url === published.url;
  const devices = data.keys.filter((k) => k.hwidBound && k.telemetry);

  function save(e) {
    e.preventDefault();
    const push = e.nativeEvent.submitter?.value === 'push';
    if (push && !window.confirm('Push this update to every connected device and post release notes to Discord?')) return;
    const fields = new FormData(e.currentTarget);
    post(
      {
        action: push ? 'pushUpdateAll' : 'updateConfig',
        ...Object.fromEntries(fields),
        latestAppVersion: version.trim(),
        updateNotes: notes.trim(),
        forceUpdate: fields.has('forceUpdate'),
      },
      push ? 'Update sent to devices & Discord!' : 'Release saved.',
    );
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-3">
      <form onSubmit={save} className={card + ' xl:col-span-2'}>
        <div className={toolbar}>
          <h3 className={heading}>ReLife Rejoiner</h3>
          <span className={muted}>
            Live {c.latestAppVersion || '—'} · Update #{c.updateEpoch || 0}
          </span>
        </div>
        <p role="status" className={muted}>
          {!github
            ? 'Could not verify the published GitHub APK. Refresh to try again.'
            : !data.canLoadGithubRelease
              ? `GitHub v${github} is older than the saved version. The saved release is unchanged.`
              : matchesPublished
                ? `GitHub v${github} · APK and release notes loaded.`
                : `GitHub v${github} is available. Your current settings are shown below.`}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Version"
            name="latestAppVersion"
            value={version}
            onChange={(e) => setEdits({ ...release, version: e.target.value })}
          />
          <Field
            label="Minimum version"
            name="minAppVersion"
            placeholder="Optional"
            defaultValue={c.minAppVersion}
          />
        </div>
        {data.canLoadGithubRelease && !matchesPublished && (
          <button
            className={secondary}
            type="button"
            onClick={() => {
              setEdits(null);
              setUsePublished(true);
            }}
          >
            Load GitHub v{github} and release notes
          </button>
        )}
        <Field
          label="APK download URL"
          type="url"
          name="clonerApkUrl"
          value={url}
          onChange={(e) => setEdits({ ...release, url: e.target.value })}
        />
        <Field
          label="Delta Drive folder URL"
          type="url"
          name="deltaDriveUrl"
          defaultValue={c.deltaDriveUrl}
        />
        <Field label="Release notes">
          <textarea
            className={field}
            name="updateNotes"
            rows={6}
            value={notes}
            onChange={(e) => setEdits({ ...release, notes: e.target.value })}
          />
        </Field>
        <Toggle name="forceUpdate" label="Require update" defaultChecked={c.forceUpdate} />
        <p className={muted}>
          Pushing notifies all ReLife apps and tells the ReLife Bot to post release notes in Discord channel{' '}
          <code>1585655471732293733</code>.
        </p>
        <div className={row + ' admin-actions'}>
          <button className={secondary}>Save only</button>
          <button className={primary} value="push">
            <Rocket size={15} />
            Push to all devices
          </button>
        </div>
      </form>
      <section className={card}>
        <h3 className={heading}>Device versions</h3>
        {!devices.length && <p className={empty}>No devices reporting.</p>}
        {devices.map((k) => (
          <div className={toolbar} key={k.key}>
            <div className="text-sm">
              {k.boundDeviceLabel}
              <p className={muted}>{k.ownerGlobalName || k.ownerUsername}</p>
            </div>
            <span className="text-sm">{k.telemetry.appVersion || '—'}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
