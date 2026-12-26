import { useEffect, useState } from 'react';
import { KeyRound, Rocket, Shield, Sliders, Users } from 'lucide-react';
import { AdminTabs, Status, empty, request } from './AdminControls.jsx';
import { Members, StaffPermissions } from './AdminMembers.jsx';
import AdminKeys from './AdminKeys.jsx';
import { AppUpdates, SiteSettings } from './AdminSettings.jsx';

export default function AdminPanel({ isOwner, isStaff = false, permissions = [] }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('all');
  const canMembers =
    isOwner || permissions.includes('members') || permissions.some((p) => p.startsWith('members_'));
  const canKeys =
    isOwner || permissions.includes('keys') || permissions.some((p) => p.startsWith('keys_'));

  function clearNotice() {
    setNotice('');
    setError('');
  }

  async function load(force = false, signal) {
    setBusy(true);
    try {
      const next = await request(force ? 'admin?refresh=1' : 'admin', null, signal);
      setData({ ...next, refreshRelease: force && selected === 'updates' });
    } catch (err) {
      if (!signal?.aborted) setError(err.message);
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    if (!canMembers && !canKeys) return;
    const controller = new AbortController();
    setData(null);
    load(false, controller.signal);
    return () => controller.abort();
  }, [canMembers, canKeys, isOwner]);

  async function post(body, message) {
    if (busy) return;
    clearNotice();
    setBusy(true);
    try {
      const result = await request('admin', body);
      setNotice(message || 'Updated ' + result.updated + ' keys.');
      if (body.action === 'setMemberRole' || body.action === 'setVerifiedSeller') {
        setData((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === body.accountId ? result.user : u)),
        }));
      } else if (body.action === 'setStaffPermissions') {
        setData((prev) => ({ ...prev, staffPermissions: result.staffPermissions }));
      } else if (body.action === 'setSupportPermissions') {
        setData((prev) => ({ ...prev, supportPermissions: result.supportPermissions }));
      } else {
        await load();
      }
      return result;
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const tabs = [
    canMembers && ['members', 'Members', Users],
    isOwner && ['staff', 'Permissions', Shield],
    canKeys && ['keys', 'License keys', KeyRound],
    isOwner && ['settings', 'Settings', Sliders],
    isOwner && ['updates', 'App updates', Rocket],
  ].filter(Boolean);
  const current = tabs.some(([id]) => id === selected) ? selected : tabs[0]?.[0];
  function select(id) {
    clearNotice();
    setSelected(id);
  }

  if (!current) return null;
  return (
    <div className="admin-panel space-y-5 text-sm text-white [overflow-wrap:anywhere]">
      <AdminTabs
        tabs={tabs}
        current={current}
        select={select}
        loading={busy}
        refresh={() => {
          clearNotice();
          load(true);
        }}
      />
      <Status error={error} notice={notice} />
      {!data && busy && (
        <p className={empty} role="status">
          Loading…
        </p>
      )}
      {data && (
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          {current === 'members' && (
            <Members
              users={data.users}
              isOwner={isOwner}
              isStaff={isStaff}
              viewerPermissions={permissions}
              permissions={data.staffPermissions || []}
              supportPermissions={data.supportPermissions || []}
              post={post}
              busy={busy}
              error={error}
              clearNotice={clearNotice}
              filter={filter}
              setFilter={setFilter}
            />
          )}
          {current === 'staff' && (
            <StaffPermissions
              permissions={data.staffPermissions || []}
              supportPermissions={data.supportPermissions || []}
              users={data.users}
              post={post}
              showStaff={() => {
                setFilter('staff');
                select('members');
              }}
              showSupport={() => {
                setFilter('support');
                select('members');
              }}
            />
          )}
          {current === 'keys' && (
            <AdminKeys keys={data.keys} post={post} isOwner={isOwner} permissions={permissions} />
          )}
          {current === 'settings' && (
            <SiteSettings key={JSON.stringify(data.config)} data={data} post={post} />
          )}
          {current === 'updates' && (
            <AppUpdates
              key={JSON.stringify(data.config, [
                'latestAppVersion', 'updateNotes', 'clonerApkUrl', 'updateEpoch',
                'minAppVersion', 'forceUpdate', 'deltaDriveUrl',
              ])}
              data={data}
              post={post}
            />
          )}
        </fieldset>
      )}
    </div>
  );
}
