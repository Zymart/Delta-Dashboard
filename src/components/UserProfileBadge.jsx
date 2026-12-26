import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Clock,
  Crown,
  Gamepad2,
  Headphones,
  Info,
  Shield,
  ShieldCheck,
  Star,
  Store,
  UserCheck,
} from 'lucide-react';
import { request } from '../lib/api';
import Dialog from './Dialog';

const COLORS = ['#ff9494', '#a8bcff', '#f2bd73', '#79dec3', '#c49bff', '#f4a3c9'];
const profileCache = new Map();
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' });

export const ROLE_META = {
  owner: {
    label: 'Owner',
    Icon: Crown,
    className: 'border-amber-400/35 bg-amber-400/15 text-amber-200',
  },
  staff: {
    label: 'Staff',
    Icon: Shield,
    className: 'border-rose-400/35 bg-rose-400/15 text-rose-200',
  },
  support: {
    label: 'Support',
    Icon: Headphones,
    className: 'border-cyan-400/35 bg-cyan-400/15 text-cyan-200',
  },
};

export function fetchPublicProfile(profileId, force = false) {
  if (!profileId) return Promise.resolve(null);
  const cached = profileCache.get(profileId);
  if (!force && cached && Date.now() - cached.at < 30_000) {
    return Promise.resolve(cached.data);
  }
  return request('profile?id=' + encodeURIComponent(profileId))
    .then(({ profile }) => {
      profileCache.set(profileId, { data: profile, at: Date.now() });
      return profile;
    })
    .catch(() => null);
}

export function invalidatePublicProfileCache(profileId) {
  if (profileId) profileCache.delete(profileId);
  else profileCache.clear();
}

export function ProfileAvatar({ src, name = 'M', size = 'sm' }) {
  const initial = (name || 'M').trim().slice(0, 1).toUpperCase() || 'M';
  const color = COLORS[initial.charCodeAt(0) % COLORS.length];
  const dim =
    size === 'lg' ? 'size-14 text-lg' : size === 'md' ? 'size-9 text-sm' : 'size-6 text-xs';
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className={`${dim} shrink-0 rounded-full border border-white/15 object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${dim} inline-grid shrink-0 place-items-center rounded-full font-bold`}
      style={{ color, background: color + '22' }}
    >
      {initial}
    </span>
  );
}

export function RoleTitleBadge({ role, verified }) {
  const meta = ROLE_META[role];
  return (
    <>
      {verified && (
        <span role="img" title="Verified seller" aria-label="Verified seller" className="inline-flex shrink-0">
          <BadgeCheck size={16} className="fill-sky-400 text-[#101115]" aria-hidden="true" />
        </span>
      )}
      {meta && (
        <span
          className={
            'inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold leading-none ' +
            meta.className
          }
        >
          <meta.Icon size={11} aria-hidden="true" />
          {meta.label}
        </span>
      )}
    </>
  );
}

export function UserBackgroundModal({ profileId, title = 'User background', close }) {
  const [profile, setProfile] = useState(() => profileCache.get(profileId)?.data || null);
  const [loading, setLoading] = useState(!profile);
  const [vouchTab, setVouchTab] = useState('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPublicProfile(profileId, true).then((data) => {
      if (!active) return;
      setProfile(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [profileId]);

  const vouches = (profile?.vouches || []).filter((v) => vouchTab === 'all' || v.type === vouchTab);

  return (
    <Dialog title={title} close={close} wide>
      <div className="editor space-y-5 text-left">
        {loading && !profile ? (
          <p role="status" className="muted py-8 text-center text-sm">
            Loading profile…
          </p>
        ) : !profile ? (
          <p className="muted py-8 text-center text-sm">Profile details are unavailable.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-4 text-left">
              <ProfileAvatar src={profile.avatar} name={profile.nickname} size="lg" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-white">{profile.nickname}</h3>
                  <RoleTitleBadge role={profile.role} verified={profile.verified} />
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                  {profile.username && <span className="font-mono text-zinc-300">@{profile.username}</span>}
                  {profile.storeName && (
                    <span className="inline-flex items-center gap-1">
                      <Store size={12} />
                      {profile.storeName}
                    </span>
                  )}
                  {profile.joinedAt && (
                    <span>Joined {shortDate.format(new Date(profile.joinedAt))}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="relife-subcard rounded-xl p-3 text-center">
                <div className="flex items-center justify-center gap-1 text-base font-bold text-amber-300">
                  <Star size={15} fill="currentColor" />
                  {profile.stats.totalVouches ? profile.stats.avgRating.toFixed(1) : '—'}
                </div>
                <div className="muted mt-0.5 text-[11px]">Avg rating</div>
              </div>
              <div className="relife-subcard rounded-xl p-3 text-center">
                <div className="text-base font-bold text-white">{profile.stats.totalVouches}</div>
                <div className="muted mt-0.5 text-[11px]">Total vouches</div>
              </div>
              <div className="relife-subcard rounded-xl p-3 text-center">
                <div className="text-base font-bold text-emerald-300">{profile.stats.completedDeals}</div>
                <div className="muted mt-0.5 text-[11px]">Completed deals</div>
              </div>
            </div>

            {(profile.robloxUsername || profile.activeHours) && (
              <div className="flex flex-wrap gap-2 text-left text-xs">
                {profile.robloxUsername && (
                  <span className="relife-subcard inline-flex items-center gap-2 rounded-xl px-3 py-2 text-zinc-300">
                    <Gamepad2 size={14} className="shrink-0 text-cyan-300" />
                    <span className="muted">Roblox:</span>
                    <b className="text-white">{profile.robloxUsername}</b>
                  </span>
                )}
                {profile.activeHours && (
                  <span className="relife-subcard inline-flex items-center gap-2 rounded-xl px-3 py-2 text-zinc-300">
                    <Clock size={14} className="shrink-0 text-emerald-300" />
                    <span className="muted">Active:</span>
                    <b className="text-white">{profile.activeHours}</b>
                  </span>
                )}
              </div>
            )}

            {profile.bio && (
              <section className="relife-subcard space-y-2 rounded-xl p-4 text-left">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">About</h4>
                <p className="whitespace-pre-wrap text-left text-sm leading-relaxed text-zinc-200">
                  {profile.bio}
                </p>
              </section>
            )}

            {profile.contactNote && (
              <section className="relife-subcard space-y-2 rounded-xl p-4 text-left">
                <h4 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  <Info size={13} />
                  Services & Info
                </h4>
                <p className="whitespace-pre-wrap text-left text-sm leading-relaxed text-zinc-200">
                  {profile.contactNote}
                </p>
              </section>
            )}

            <div className="space-y-3">
              <div className="bar">
                <h4 className="text-sm font-semibold text-white">Vouch history</h4>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['all', `All (${profile.stats.totalVouches})`],
                    ['seller', `Seller (${profile.stats.sellerVouches})`],
                    ['buyer', `Buyer (${profile.stats.buyerVouches})`],
                    ['midman', `Midman (${profile.stats.midmanVouches})`],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setVouchTab(key)}
                      className={
                        'cursor-pointer rounded-lg border px-2.5 py-1 text-xs transition ' +
                        (vouchTab === key
                          ? 'border-[#ff686e] bg-[#ff686e]/15 text-white'
                          : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white')
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {vouches.length === 0 ? (
                <p className="muted rounded-xl border border-white/10 bg-black/15 py-6 text-center text-xs">
                  No vouches in this category yet.
                </p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {vouches.map((v) => (
                    <article key={v.id} className="relife-subcard space-y-2 rounded-xl p-3 text-left text-xs">
                      <div className="bar">
                        <span className="font-semibold text-white">
                          {v.product}
                          <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[10px] capitalize text-zinc-300">
                            {v.type}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-amber-300">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              size={12}
                              fill={n <= Math.round(Number(v.rating || 0)) ? 'currentColor' : 'none'}
                              aria-hidden="true"
                            />
                          ))}
                        </span>
                      </div>
                      {v.type === 'midman' && (v.buyerReview || v.sellerReview) ? (
                        <div className="space-y-1.5">
                          {v.buyerReview && (
                            <p className="text-zinc-300">
                              <b className="text-cyan-200">Buyer ({v.buyerReview.author}):</b>{' '}
                              {v.buyerReview.rating}★ {v.buyerReview.text}
                            </p>
                          )}
                          {v.sellerReview && (
                            <p className="text-zinc-300">
                              <b className="text-emerald-200">Seller ({v.sellerReview.author}):</b>{' '}
                              {v.sellerReview.rating}★ {v.sellerReview.text}
                            </p>
                          )}
                        </div>
                      ) : (
                        <>
                          {v.text && <p className="whitespace-pre-wrap text-zinc-300">{v.text}</p>}
                          {v.proofImage && (
                            <a href={v.proofImage} target="_blank" rel="noopener noreferrer" className="block">
                              <img
                                src={v.proofImage}
                                alt="Transaction proof"
                                loading="lazy"
                                className="max-h-36 rounded-lg border border-white/10 object-cover"
                              />
                            </a>
                          )}
                        </>
                      )}
                      <div className="bar muted text-[11px]">
                        <span>By {v.author}</span>
                        {v.createdAt && <time>{shortDate.format(new Date(v.createdAt))}</time>}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Hover on PC (fine pointer) to preview a user's profile card, or click/tap on mobile or PC
 * to inspect their full background & vouches.
 */
export function ProfileTrigger({ profileId, name, title = 'User background', className = '', children }) {
  const [hovered, setHovered] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [preview, setPreview] = useState(() => profileCache.get(profileId)?.data || null);
  const enterTimer = useRef(null);
  const leaveTimer = useRef(null);

  useEffect(() => {
    return () => {
      clearTimeout(enterTimer.current);
      clearTimeout(leaveTimer.current);
    };
  }, []);

  if (!profileId) {
    return <span className={className}>{children || name}</span>;
  }

  function handleMouseEnter() {
    if (typeof window !== 'undefined' && window.matchMedia && !window.matchMedia('(hover: hover)').matches) {
      return;
    }
    clearTimeout(leaveTimer.current);
    enterTimer.current = setTimeout(() => {
      setHovered(true);
      fetchPublicProfile(profileId).then((data) => {
        if (data) setPreview(data);
      });
    }, 160);
  }

  function handleMouseLeave() {
    clearTimeout(enterTimer.current);
    leaveTimer.current = setTimeout(() => setHovered(false), 180);
  }

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setHovered(false);
          setModalOpen(true);
        }}
        className={
          'inline-flex cursor-pointer items-center gap-1.5 rounded text-left hover:underline focus-visible:outline ' +
          className
        }
      >
        {children || name}
      </button>

      {hovered && !modalOpen && (
        <div
          role="tooltip"
          onMouseEnter={() => clearTimeout(leaveTimer.current)}
          onMouseLeave={handleMouseLeave}
          className="absolute bottom-full left-0 z-50 mb-2 w-64 rounded-xl border border-white/15 bg-[#12141e] p-3 text-left text-xs text-white shadow-2xl"
        >
          {!preview ? (
            <p className="muted py-2 text-center">Loading profile…</p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5">
                <ProfileAvatar src={preview.avatar} name={preview.nickname} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <strong className="truncate text-sm text-white">{preview.nickname}</strong>
                    <RoleTitleBadge role={preview.role} verified={preview.verified} />
                  </div>
                  {preview.username && <p className="muted truncate font-mono">@{preview.username}</p>}
                </div>
              </div>
              {preview.bio && (
                <p className="line-clamp-2 text-[11.5px] leading-snug text-zinc-300">{preview.bio}</p>
              )}
              <div className="flex items-center gap-3 text-[11px] text-zinc-300">
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Star size={12} fill="currentColor" />
                  {preview.stats.totalVouches ? preview.stats.avgRating.toFixed(1) : 'New'}
                </span>
                <span>{preview.stats.totalVouches} vouches</span>
                <span>{preview.stats.completedDeals} deals</span>
              </div>
              <button
                type="button"
                className="btn w-full justify-center !py-1.5 text-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  setHovered(false);
                  setModalOpen(true);
                }}
              >
                <ShieldCheck size={13} />
                Check full background
              </button>
            </div>
          )}
        </div>
      )}

      {modalOpen && (
        <UserBackgroundModal profileId={profileId} title={title} close={() => setModalOpen(false)} />
      )}
    </span>
  );
}

export function CheckBackgroundButton({ profileId, label = 'Check background', className = 'btn' }) {
  const [open, setOpen] = useState(false);
  if (!profileId) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <UserCheck size={15} />
        {label}
      </button>
      {open && <UserBackgroundModal profileId={profileId} title={label} close={() => setOpen(false)} />}
    </>
  );
}
