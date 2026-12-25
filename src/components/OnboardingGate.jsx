import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Gamepad2,
  Gift,
  LogOut,
  Sparkles,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { request } from '../lib/api';
import { compressImageFile } from '../lib/imageUtils';
import { ProfileAvatar, invalidatePublicProfileCache } from './UserProfileBadge';

const SOURCES = [
  { id: 'facebook', label: 'Facebook', hint: 'Saw a post, page, or group on Facebook' },
  { id: 'tiktok', label: 'TikTok', hint: 'Found a video or live on TikTok' },
  { id: 'discord', label: 'Discord', hint: 'Joined from a Discord server or DM' },
  { id: 'friend', label: 'Invited by a Friend', hint: 'Enter your friend’s invite code below' },
];

export default function OnboardingGate({
  user,
  needsProfile,
  needsDiscovery,
  onCompleted,
  onLogout,
}) {
  const pendingRef = (() => {
    try {
      return localStorage.getItem('relife_pending_ref') || '';
    } catch {
      return '';
    }
  })();

  const [source, setSource] = useState(pendingRef ? 'friend' : '');
  const [inviteCode, setInviteCode] = useState(pendingRef);
  const [nickname, setNickname] = useState(user?.globalName || user?.username || '');
  const [bio, setBio] = useState('');
  const [robloxUsername, setRobloxUsername] = useState('');
  const [activeHours, setActiveHours] = useState('');
  const [avatar, setAvatar] = useState(
    user?.customAvatar ||
      (user?.avatar && user?.id
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
        : ''),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef(null);

  useEffect(() => {
    if (!nickname && (user?.globalName || user?.username)) {
      setNickname(user.globalName || user.username);
    }
  }, [user, nickname]);

  async function pickAvatar(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const dataUrl = await compressImageFile(file, {
        maxWidth: 420,
        maxHeight: 420,
        quality: 0.86,
        forceJpeg: true,
      });
      setAvatar(dataUrl);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    setError('');

    if (needsDiscovery) {
      if (!source) {
        setError('Please select where you found this website.');
        return;
      }
      if (source === 'friend' && !inviteCode.trim()) {
        setError('Please enter your friend’s invite code.');
        return;
      }
    }
    if (needsProfile && !nickname.trim()) {
      setError('Please enter your public nickname.');
      return;
    }

    setSaving(true);
    try {
      if (needsDiscovery) {
        await request('referrals', {
          action: 'completeOnboarding',
          discoverySource: source,
          inviteCode: source === 'friend' ? inviteCode.trim() : '',
        });
        try {
          localStorage.removeItem('relife_pending_ref');
        } catch {}
      }

      if (needsProfile) {
        const { profile } = await request('profile', {
          nickname: nickname.trim(),
          bio: bio.trim(),
          robloxUsername: robloxUsername.trim(),
          activeHours: activeHours.trim(),
          ...(avatar.startsWith('data:image/') ? { avatar } : {}),
        });
        if (profile?.id) invalidatePublicProfileCache(profile.id);
      }

      await onCompleted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="anim-enter mx-auto w-full max-w-2xl py-4 sm:py-8">
      <div className="relife-card space-y-6 rounded-2xl p-5 sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ff686e]/15 px-3 py-1 text-xs font-semibold text-[#ff959a]">
              <Sparkles size={13} /> Quick Account Setup
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              {needsDiscovery && needsProfile
                ? 'Welcome to ReLife!'
                : needsProfile
                  ? 'Configure your profile'
                  : 'One quick question'}
            </h1>
            <p className="text-sm text-zinc-400">
              Complete this once to unlock Store, Marketplace, Giveaways, and your personal Invite Code.
            </p>
          </div>
          {onLogout && (
            <button type="button" className="btn plain text-xs" onClick={onLogout} disabled={saving}>
              <LogOut size={14} /> Sign out
            </button>
          )}
        </header>

        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}

        <form onSubmit={submit} className="space-y-6">
          {needsDiscovery && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Users size={16} className="text-cyan-300" />
                <span>Where did you find this website?</span>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {SOURCES.map((opt) => {
                  const selected = source === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSource(opt.id);
                        setError('');
                      }}
                      className={
                        'flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition ' +
                        (selected
                          ? 'border-[#ff686e] bg-[#ff686e]/15 text-white shadow-sm'
                          : 'border-white/10 bg-white/[0.03] text-zinc-200 hover:border-white/25 hover:bg-white/[0.06]')
                      }
                    >
                      <span className="flex w-full items-center justify-between text-sm font-semibold">
                        <span>{opt.label}</span>
                        {selected && <Check size={15} className="text-[#ff777e]" />}
                      </span>
                      <span className="text-xs text-zinc-400">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>

              {source === 'friend' && (
                <div className="relife-subcard space-y-2 rounded-xl border border-cyan-400/25 p-4">
                  <label className="block space-y-1.5 text-sm">
                    <span className="flex items-center gap-1.5 font-semibold text-cyan-200">
                      <UserPlus size={15} /> Friend’s Invite Code
                    </span>
                    <input
                      className="field font-mono uppercase tracking-wider"
                      required
                      maxLength={24}
                      placeholder="e.g. RL-A7K2M9"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    />
                  </label>
                  <p className="text-xs text-zinc-400">
                    Your friend gets +1 invite toward Giveaways, and you will also get your own permanent invite code!
                  </p>
                </div>
              )}
            </div>
          )}

          {needsProfile && (
            <div className="space-y-4 border-t border-white/10 pt-5">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-white">Configure your public profile</h2>
                <p className="text-xs text-zinc-400">
                  Buyers, sellers, and giveaway winners see your nickname and profile info.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <ProfileAvatar src={avatar} name={nickname || 'Member'} size="lg" />
                <div className="space-y-1">
                  <input
                    ref={fileInput}
                    hidden
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={pickAvatar}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={saving}
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload size={15} /> Upload avatar (optional)
                  </button>
                  <p className="text-xs text-zinc-400">Uses your Discord avatar by default.</p>
                </div>
              </div>

              <label className="block space-y-1.5 text-sm">
                <span>
                  Nickname <span className="text-rose-300">*</span>
                </span>
                <input
                  className="field"
                  required
                  maxLength={40}
                  placeholder="How people should see you on ReLife"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                />
              </label>

              <label className="block space-y-1.5 text-sm">
                <span>
                  About me / Bio <span className="muted">(optional)</span>
                </span>
                <textarea
                  className="field"
                  rows={2}
                  maxLength={500}
                  placeholder="Short intro about yourself or the games you play…"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <Gamepad2 size={14} className="text-cyan-300" /> Roblox username{' '}
                    <span className="muted">(optional)</span>
                  </span>
                  <input
                    className="field"
                    maxLength={40}
                    placeholder="e.g. @YourRoblox"
                    value={robloxUsername}
                    onChange={(e) => setRobloxUsername(e.target.value)}
                  />
                </label>
                <label className="block space-y-1.5 text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={14} className="text-emerald-300" /> Active hours{' '}
                    <span className="muted">(optional)</span>
                  </span>
                  <input
                    className="field"
                    maxLength={80}
                    placeholder="e.g. 9 AM – 11 PM PHT"
                    value={activeHours}
                    onChange={(e) => setActiveHours(e.target.value)}
                  />
                </label>
              </div>
            </div>
          )}

          {user?.inviteCode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/5 px-4 py-3 text-xs text-emerald-200">
              <span className="flex items-center gap-2">
                <Gift size={15} className="shrink-0 text-emerald-300" />
                Your permanent invite code is ready:
              </span>
              <strong className="font-mono text-sm tracking-wider text-white">{user.inviteCode}</strong>
            </div>
          )}

          <div className="form-actions pt-1">
            <button type="submit" className="btn primary w-full sm:w-auto" disabled={saving}>
              <Check size={16} />
              {saving ? 'Saving setup…' : 'Save & Continue'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
