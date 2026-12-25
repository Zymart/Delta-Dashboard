import { useEffect, useRef, useState } from 'react';
import { Check, Clock, Gamepad2, Info, Star, Trash2, Upload } from 'lucide-react';
import { request } from '../lib/api';
import { compressImageFile } from '../lib/imageUtils';
import {
  ProfileAvatar,
  RoleTitleBadge,
  invalidatePublicProfileCache,
} from './UserProfileBadge';

export default function ProfilePanel({ onProfileUpdated }) {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({
    nickname: '',
    bio: '',
    robloxUsername: '',
    activeHours: '',
    contactNote: '',
    avatar: '',
    clearAvatar: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInput = useRef(null);

  useEffect(() => {
    let active = true;
    request('profile')
      .then(({ profile: p }) => {
        if (!active) return;
        setProfile(p);
        setForm({
          nickname: p.nickname || '',
          bio: p.bio || '',
          robloxUsername: p.robloxUsername || '',
          activeHours: p.activeHours || '',
          contactNote: p.contactNote || '',
          avatar: p.avatar || '',
          clearAvatar: false,
        });
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function pickAvatar(e) {
    const file = e.target.files[0];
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
      setForm((prev) => ({ ...prev, avatar: dataUrl, clearAvatar: false }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { profile: updated } = await request('profile', {
        nickname: form.nickname,
        bio: form.bio,
        robloxUsername: form.robloxUsername,
        activeHours: form.activeHours,
        contactNote: form.contactNote,
        ...(form.clearAvatar
          ? { clearAvatar: true }
          : form.avatar.startsWith('data:image/')
            ? { avatar: form.avatar }
            : {}),
      });
      setProfile(updated);
      setForm((prev) => ({ ...prev, avatar: updated.avatar || '', clearAvatar: false }));
      invalidatePublicProfileCache(updated.id);
      setNotice('Profile updated! Your nickname and info are now visible across Marketplace and chats.');
      onProfileUpdated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="empty" role="status">
        Loading profile…
      </div>
    );
  }

  return (
    <section className="space-y-6">
      <div className="bar">
        <h1 className="page-title">My Profile</h1>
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

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <form className="relife-card space-y-4 rounded-2xl p-5" onSubmit={submit}>
          <div className="flex flex-wrap items-center gap-4 border-b border-white/10 pb-4">
            <ProfileAvatar src={form.clearAvatar ? '' : form.avatar} name={form.nickname || profile?.nickname} size="lg" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-base text-white">{form.nickname || profile?.nickname || 'Member'}</strong>
                <RoleTitleBadge role={profile?.role} verified={profile?.verified} />
              </div>
              {profile?.username && <p className="muted font-mono text-xs">@{profile.username}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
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
                <Upload size={15} />
                Upload photo
              </button>
              {form.avatar && !form.clearAvatar && (
                <button
                  type="button"
                  className="btn plain error"
                  disabled={saving}
                  onClick={() => setForm((prev) => ({ ...prev, avatar: '', clearAvatar: true }))}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>

          <label className="block space-y-1.5 text-sm">
            <span>Nickname (display name shown on posts & chat)</span>
            <input
              className="field"
              maxLength={40}
              required
              placeholder="Your public nickname"
              value={form.nickname}
              onChange={(e) => setForm((prev) => ({ ...prev, nickname: e.target.value }))}
            />
          </label>

          <label className="block space-y-1.5 text-sm">
            <span>About me / Bio</span>
            <textarea
              className="field"
              rows={4}
              maxLength={500}
              placeholder="Tell buyers and sellers about your services, reliability, or rules…"
              value={form.bio}
              onChange={(e) => setForm((prev) => ({ ...prev, bio: e.target.value }))}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Gamepad2 size={14} className="text-cyan-300" /> Roblox username <span className="muted">(optional)</span>
              </span>
              <input
                className="field"
                maxLength={40}
                placeholder="e.g. @YourRobloxUser"
                value={form.robloxUsername}
                onChange={(e) => setForm((prev) => ({ ...prev, robloxUsername: e.target.value }))}
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Clock size={14} className="text-emerald-300" /> Active hours <span className="muted">(optional)</span>
              </span>
              <input
                className="field"
                maxLength={80}
                placeholder="e.g. 9 AM – 11 PM PHT"
                value={form.activeHours}
                onChange={(e) => setForm((prev) => ({ ...prev, activeHours: e.target.value }))}
              />
            </label>
          </div>

          <label className="block space-y-1.5 text-sm">
            <span className="inline-flex items-center gap-1.5">
              <Info size={14} className="text-amber-300" /> Services & extra info <span className="muted">(optional)</span>
            </span>
            <textarea
              className="field"
              rows={3}
              maxLength={600}
              placeholder="e.g. Anime Adventures Pilot — 7 Days ₱100 · 14 Days ₱180 · Fast response"
              value={form.contactNote}
              onChange={(e) => setForm((prev) => ({ ...prev, contactNote: e.target.value }))}
            />
          </label>

          <div className="form-actions pt-2">
            <button type="submit" className="btn primary" disabled={saving}>
              <Check size={16} />
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>

        {profile && (
          <aside className="relife-card space-y-4 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-white">Public background preview</h2>
            <p className="muted text-xs">
              This is what buyers, sellers, and staff see when they hover or click your profile.
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div className="relife-subcard rounded-xl p-3 text-center">
                <div className="flex items-center justify-center gap-1 text-base font-bold text-amber-300">
                  <Star size={14} fill="currentColor" />
                  {profile.stats.totalVouches ? profile.stats.avgRating.toFixed(1) : '—'}
                </div>
                <div className="muted text-[11px]">Rating</div>
              </div>
              <div className="relife-subcard rounded-xl p-3 text-center">
                <div className="text-base font-bold text-white">{profile.stats.totalVouches}</div>
                <div className="muted text-[11px]">Vouches</div>
              </div>
              <div className="relife-subcard rounded-xl p-3 text-center">
                <div className="text-base font-bold text-emerald-300">{profile.stats.completedDeals}</div>
                <div className="muted text-[11px]">Deals</div>
              </div>
            </div>
            <div className="relife-subcard space-y-2 rounded-xl p-3.5 text-xs">
              <div className="flex justify-between text-zinc-300">
                <span>Seller vouches</span>
                <b className="text-white">{profile.stats.sellerVouches}</b>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Buyer vouches</span>
                <b className="text-white">{profile.stats.buyerVouches}</b>
              </div>
              <div className="flex justify-between text-zinc-300">
                <span>Midman vouches</span>
                <b className="text-white">{profile.stats.midmanVouches}</b>
              </div>
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}
