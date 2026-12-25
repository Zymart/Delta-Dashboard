import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Gift,
  Link2,
  RefreshCw,
  Share2,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react';
import { request } from '../lib/api';
import { ProfileAvatar, ProfileTrigger } from './UserProfileBadge';

const SOURCE_LABELS = {
  facebook: 'Facebook',
  tiktok: 'TikTok',
  discord: 'Discord',
  friend: 'Invited by a Friend',
};

const dateFmt = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export default function ReferralsPanel({ onNavigate, onSessionRefresh }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [claiming, setClaiming] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await request('referrals');
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const ref = data?.referral;
  const leaderboard = data?.leaderboard || [];
  const shareLink = ref?.code ? `${location.origin}/?ref=${encodeURIComponent(ref.code)}` : '';

  async function copyText(key, value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(''), 2200);
    } catch {
      setError('Could not copy automatically. Please select and copy manually.');
    }
  }

  async function submitClaim(e) {
    e.preventDefault();
    if (claiming || !claimCode.trim()) return;
    setClaiming(true);
    setError('');
    setNotice('');
    try {
      await request('referrals', {
        action: 'claimInviteCode',
        inviteCode: claimCode.trim(),
      });
      setClaimCode('');
      setNotice('Invite code linked! Your friend has been credited +1 invite.');
      await Promise.all([load(), onSessionRefresh?.()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setClaiming(false);
    }
  }

  if (loading) {
    return (
      <div className="empty" role="status">
        Loading your invite dashboard…
      </div>
    );
  }

  return (
    <section className="space-y-6">
      <div className="bar flex-wrap gap-3">
        <div>
          <h1 className="page-title">Refer & Invite</h1>
          <p className="muted text-xs">
            Invite friends with your permanent unique code to unlock Giveaways and climb the leaderboard.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <button type="button" className="btn primary" onClick={() => onNavigate('/giveaways')}>
              <Gift size={16} /> View Giveaways
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Refresh invites" onClick={load}>
            <RefreshCw size={17} />
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}

      {/* Permanent Unique Invite Code Hero Card */}
      <div className="relife-card relative overflow-hidden rounded-2xl border border-[#ff686e]/25 p-6">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ff686e]/15 px-3 py-1 text-xs font-semibold text-[#ff9499]">
              <Share2 size={13} /> Permanent Unique Invite Code
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span className="select-all font-mono text-3xl font-extrabold tracking-[0.14em] text-white sm:text-4xl">
                {ref?.code || '—'}
              </span>
              <button
                type="button"
                className="btn primary"
                onClick={() => copyText('code', ref?.code)}
              >
                {copied === 'code' ? <Check size={16} /> : <Copy size={16} />}
                {copied === 'code' ? 'Code Copied!' : 'Copy Code'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => copyText('link', shareLink)}
              >
                {copied === 'link' ? <Check size={16} /> : <Link2 size={16} />}
                {copied === 'link' ? 'Link Copied!' : 'Copy Invite Link'}
              </button>
            </div>
            <p className="muted max-w-xl text-xs leading-relaxed">
              Share your code or link. When a new user signs up and selects <b>Invited by a Friend</b> with your code,
              they are added to your stats automatically — and they receive their own permanent invite code too!
            </p>
          </div>

          <div className="relife-subcard min-w-[140px] rounded-2xl border border-emerald-400/20 px-5 py-4 text-center">
            <div className="text-3xl font-extrabold tabular-nums text-emerald-300">{ref?.inviteCount ?? 0}</div>
            <div className="muted mt-0.5 text-xs font-medium">Total Invites</div>
          </div>
        </div>

        {shareLink && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs">
            <span className="muted shrink-0">Direct invite link:</span>
            <span className="min-w-0 flex-1 select-all truncate font-mono text-cyan-200">{shareLink}</span>
          </div>
        )}
      </div>

      {/* Stats Summary Row */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="relife-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Users size={15} className="text-emerald-300" /> Verified Referrals
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-white">{ref?.inviteCount ?? 0}</div>
          <p className="muted mt-1 text-xs">Counts directly toward Giveaway invite requirements.</p>
        </div>

        <div className="relife-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <UserPlus size={15} className="text-cyan-300" /> Referred By
          </div>
          <div className="mt-2">
            {ref?.referredBy ? (
              <div className="flex items-center gap-2">
                <ProfileAvatar src={ref.referredByAvatar} name={ref.referredByName || 'Friend'} size="sm" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{ref.referredByName || 'Friend'}</div>
                  <div className="muted font-mono text-[11px]">{ref.referredByCode}</div>
                </div>
              </div>
            ) : (
              <div className="text-sm font-medium text-zinc-300">No inviter linked yet</div>
            )}
          </div>
        </div>

        <div className="relife-card rounded-2xl p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Share2 size={15} className="text-amber-300" /> How you found ReLife
          </div>
          <div className="mt-2 text-base font-semibold text-white">
            {SOURCE_LABELS[ref?.discoverySource] || 'Not specified'}
          </div>
          <p className="muted mt-1 text-xs">Permanent invite code active on your account.</p>
        </div>
      </div>

      {/* Optional one-time friend code claim for existing users who haven't claimed one */}
      {!ref?.referredBy && (
        <form
          onSubmit={submitClaim}
          className="relife-card flex flex-wrap items-end gap-3 rounded-2xl border border-cyan-400/20 p-4"
        >
          <label className="min-w-[210px] flex-1 space-y-1.5 text-sm">
            <span className="font-semibold text-white">Were you invited by a friend?</span>
            <input
              className="field font-mono uppercase tracking-wider"
              maxLength={24}
              placeholder="Enter friend’s code (e.g. RL-A7K2M9)"
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
            />
          </label>
          <button type="submit" className="btn primary" disabled={claiming || !claimCode.trim()}>
            <UserPlus size={16} />
            {claiming ? 'Linking…' : 'Apply Friend’s Code'}
          </button>
        </form>
      )}

      {/* Invited Friends + Top Inviters Leaderboard */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="relife-card space-y-4 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Users size={16} className="text-emerald-300" />
              Friends You Invited <span className="muted">({ref?.invitees?.length || 0})</span>
            </h2>
          </div>

          {!ref?.invitees?.length ? (
            <div className="relife-subcard rounded-xl p-6 text-center">
              <UserPlus size={26} className="mx-auto mb-2 text-zinc-500" />
              <p className="text-sm font-medium text-zinc-200">No invites yet</p>
              <p className="muted mt-1 text-xs">
                Copy your code <b className="font-mono text-white">{ref?.code}</b> and share it with friends!
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/10">
              {ref.invitees.map((friend) => (
                <li key={friend.id} className="flex items-center justify-between gap-3 py-2.5">
                  <ProfileTrigger profileId={friend.id} name={friend.name}>
                    <ProfileAvatar src={friend.avatar} name={friend.name} size="sm" />
                    <span className="min-w-0 text-left">
                      <span className="block truncate text-sm font-medium text-white">{friend.name}</span>
                      {friend.username && <span className="muted block text-xs">@{friend.username}</span>}
                    </span>
                  </ProfileTrigger>
                  {friend.joinedAt && (
                    <span className="muted shrink-0 text-xs">{dateFmt.format(new Date(friend.joinedAt))}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="relife-card space-y-4 rounded-2xl p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Trophy size={16} className="text-amber-300" />
            Top Inviters Leaderboard
          </h2>

          {!leaderboard.length ? (
            <div className="relife-subcard rounded-xl p-6 text-center">
              <Trophy size={26} className="mx-auto mb-2 text-zinc-500" />
              <p className="text-sm font-medium text-zinc-200">Be the #1 Inviter!</p>
              <p className="muted mt-1 text-xs">Invite your first friend to appear on the leaderboard.</p>
            </div>
          ) : (
            <ol className="space-y-2">
              {leaderboard.map((row, idx) => (
                <li
                  key={row.id}
                  className={
                    'flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 ' +
                    (row.isMe ? 'border border-[#ff686e]/35 bg-[#ff686e]/10' : 'bg-white/[0.03]')
                  }
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={
                        'grid size-7 shrink-0 place-items-center rounded-full text-xs font-extrabold ' +
                        (idx === 0
                          ? 'bg-amber-400/20 text-amber-300'
                          : idx === 1
                            ? 'bg-zinc-300/20 text-zinc-200'
                            : idx === 2
                              ? 'bg-orange-400/20 text-orange-300'
                              : 'bg-white/10 text-zinc-400')
                      }
                    >
                      #{idx + 1}
                    </span>
                    <ProfileTrigger profileId={row.id} name={row.name}>
                      <ProfileAvatar src={row.avatar} name={row.name} size="sm" />
                      <span className="truncate text-sm font-semibold text-white">
                        {row.name} {row.isMe && <span className="rank ml-1">You</span>}
                      </span>
                    </ProfileTrigger>
                  </div>
                  <span className="shrink-0 rounded-lg bg-emerald-400/15 px-2.5 py-1 text-xs font-bold tabular-nums text-emerald-300">
                    {row.inviteCount} {row.inviteCount === 1 ? 'invite' : 'invites'}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
