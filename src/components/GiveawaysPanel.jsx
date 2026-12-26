import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Gift,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { request } from '../lib/api';
import Dialog from './Dialog';
import { ProfileAvatar, ProfileTrigger } from './UserProfileBadge';

const SLICE_PALETTE = [
  '#e11d48',
  '#0284c7',
  '#d97706',
  '#7c3aed',
  '#059669',
  '#db2777',
  '#2563eb',
  '#ea580c',
  '#0d9488',
  '#9333ea',
];

const EMPTY_WHEEL_SLICES = 8;

const dateTimeFmt = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

function formatCountdown(iso, nowMs) {
  const diff = Date.parse(iso || '') - nowMs;
  if (!Number.isFinite(diff)) return '';
  if (diff <= 0) return 'Draw time reached!';
  const s = Math.floor(diff / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m left`;
  if (h > 0) return `${h}h ${m}m ${sec}s left`;
  return `${m}m ${sec}s left`;
}

function defaultDrawLocalValue() {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function SpinWheelCanvas({ segments, rotationDeg, spinning }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 360;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const outerR = size / 2 - 8;
    const wheelR = outerR - 14;
    const hasEntries = segments.length > 0;
    const n = hasEntries ? segments.length : EMPTY_WHEEL_SLICES;
    const sliceRad = (Math.PI * 2) / n;
    const rotRad = (rotationDeg * Math.PI) / 180;

    // Outer metallic ring
    const rimGrad = ctx.createRadialGradient(cx, cy, wheelR - 4, cx, cy, outerR);
    rimGrad.addColorStop(0, '#2a2233');
    rimGrad.addColorStop(0.6, '#4c2633');
    rimGrad.addColorStop(1, '#19141f');
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 196, 112, 0.55)';
    ctx.stroke();

    // Rim LED bulbs
    const bulbs = 20;
    for (let i = 0; i < bulbs; i++) {
      const a = (i / bulbs) * Math.PI * 2 + rotRad * 0.15;
      const bx = cx + Math.cos(a) * (outerR - 7);
      const by = cy + Math.sin(a) * (outerR - 7);
      const lit = spinning ? i % 2 === Math.floor(Math.abs(rotationDeg) / 25) % 2 : i % 2 === 0;
      ctx.beginPath();
      ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = lit ? '#fde68a' : 'rgba(255,255,255,0.22)';
      ctx.fill();
    }

    // Draw wheel slices rotated by rotRad; angle 0 = 12 o'clock (-PI/2)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotRad - Math.PI / 2);

    for (let i = 0; i < n; i++) {
      const start = i * sliceRad;
      const end = start + sliceRad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, wheelR, start, end);
      ctx.closePath();
      ctx.fillStyle = hasEntries
        ? SLICE_PALETTE[i % SLICE_PALETTE.length]
        : i % 2 === 0
          ? '#221c2b'
          : '#2b2236';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(15, 12, 20, 0.72)';
      ctx.stroke();

      if (hasEntries) {
        ctx.save();
        ctx.rotate(start + sliceRad / 2);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        const fontSize = n > 16 ? 10 : n > 10 ? 11.5 : 13;
        ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = 4;
        const rawName = String(segments[i].name || 'Player');
        const label = rawName.length > 14 ? rawName.slice(0, 13) + '…' : rawName;
        ctx.fillText(label, wheelR - 14, 0);
        ctx.restore();
      }
    }
    ctx.restore();

    // Inner hub
    const hubGrad = ctx.createRadialGradient(cx - 5, cy - 5, 4, cx, cy, 30);
    hubGrad.addColorStop(0, '#ff7a80');
    hubGrad.addColorStop(1, '#991b2e');
    ctx.beginPath();
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fde68a';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hasEntries ? `${n} IN` : '0 IN', cx, cy);

    ctx.restore();
  }, [segments, rotationDeg, spinning]);

  return (
    <div className="relative mx-auto flex w-full max-w-[360px] flex-col items-center select-none">
      {/* Top pointer triangle */}
      <div
        aria-hidden="true"
        className="z-10 -mb-3 h-0 w-0 border-x-[14px] border-t-[26px] border-x-transparent border-t-amber-300 drop-shadow-[0_4px_8px_rgba(0,0,0,0.75)]"
      />
      <canvas
        ref={canvasRef}
        className="h-auto w-full max-w-[360px] drop-shadow-[0_18px_36px_rgba(0,0,0,0.55)]"
      />
    </div>
  );
}

export default function GiveawaysPanel({ onNavigate, onRequireAuth }) {
  const [giveaways, setGiveaways] = useState([]);
  const [viewer, setViewer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [nowMs, setNowMs] = useState(Date.now());

  // Spin animation state
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [spinPool, setSpinPool] = useState(null);
  const [winnerBanner, setWinnerBanner] = useState(null);
  const rafRef = useRef(0);
  const rotRef = useRef(0);

  // Create giveaway modal state
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    prize: '',
    winnerCount: 1,
    drawAt: defaultDrawLocalValue(),
    minInvites: 0,
    description: '',
  });
  const [busyId, setBusyId] = useState('');
  const [confirmCancelId, setConfirmCancelId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await request('giveaways');
      setGiveaways(res.giveaways || []);
      setViewer(res.viewer || null);
      setSelectedId((prev) => {
        if (prev && (res.giveaways || []).some((g) => g.id === prev)) return prev;
        const firstOpen = (res.giveaways || []).find((g) => g.status === 'open');
        return firstOpen?.id || res.giveaways?.[0]?.id || '';
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const selected = useMemo(
    () => giveaways.find((g) => g.id === selectedId) || giveaways[0] || null,
    [giveaways, selectedId],
  );

  // Eligible remaining entries for the selected giveaway
  const liveWheelSegments = useMemo(() => {
    if (spinPool && spinPool.length) return spinPool;
    if (!selected) return [];
    const winIds = new Set((selected.winners || []).map((w) => w.id));
    const remaining = (selected.entries || []).filter((e) => !winIds.has(e.id));
    if (remaining.length) return remaining;
    if (selected.entries?.length) return selected.entries;
    return [];
  }, [selected, spinPool]);

  const animateWheelToIndex = useCallback((segmentsCount, targetIndex, onDone) => {
    cancelAnimationFrame(rafRef.current);
    setSpinning(true);
    const sliceDeg = 360 / Math.max(1, segmentsCount);
    // Pointer is at 12 o'clock (angle 0 in wheel space).
    // Slice i spans [i*sliceDeg, (i+1)*sliceDeg], center at (i + 0.5)*sliceDeg.
    // After rotating wheel clockwise by R, slice center lands at (center + R) mod 360 = 0
    // => R mod 360 = (360 - center) mod 360. Add tiny safe jitter inside the slice!
    const jitter = (Math.random() - 0.5) * sliceDeg * 0.55;
    const sliceCenter = (targetIndex + 0.5) * sliceDeg + jitter;
    const desiredMod = ((360 - (sliceCenter % 360)) + 360) % 360;

    const startRot = rotRef.current;
    const currentMod = ((startRot % 360) + 360) % 360;
    const deltaMod = ((desiredMod - currentMod) + 360) % 360;
    const fullTurns = 360 * (6 + Math.floor(Math.random() * 2));
    const endRot = startRot + fullTurns + deltaMod;
    const duration = 5200;
    const startTs = performance.now();

    function frame(now) {
      const t = Math.min(1, (now - startTs) / duration);
      // Quintic ease-out for thrilling slow-down right at the pointer!
      const ease = 1 - Math.pow(1 - t, 5);
      const cur = startRot + (endRot - startRot) * ease;
      rotRef.current = cur;
      setRotation(cur);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(frame);
      } else {
        setSpinning(false);
        onDone?.();
      }
    }
    rafRef.current = requestAnimationFrame(frame);
  }, []);

  async function spinOfficial() {
    if (spinning || !selected) return;
    setError('');
    setNotice('');
    setWinnerBanner(null);

    const winIds = new Set((selected.winners || []).map((w) => w.id));
    const poolSnapshot = (selected.entries || []).filter((e) => !winIds.has(e.id));
    if (!poolSnapshot.length) {
      setError('No eligible participants in this giveaway yet.');
      return;
    }

    setBusyId('spin');
    try {
      const res = await request('giveaways', { action: 'spin', id: selected.id });
      const idx = Math.max(
        0,
        poolSnapshot.findIndex((p) => p.id === res.pickedWinner?.id),
      );
      setSpinPool(poolSnapshot);
      animateWheelToIndex(poolSnapshot.length, idx >= 0 ? idx : res.winnerIndex || 0, () => {
        setSpinPool(null);
        setWinnerBanner({
          prize: selected.prize,
          winner: res.pickedWinner,
          official: true,
        });
        setGiveaways((prev) => prev.map((g) => (g.id === res.giveaway.id ? res.giveaway : g)));
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function createGiveaway(e) {
    e.preventDefault();
    if (busyId) return;
    setError('');
    setNotice('');
    setBusyId('create');
    try {
      const iso = new Date(form.drawAt).toISOString();
      const res = await request('giveaways', {
        action: 'create',
        prize: form.prize.trim(),
        winnerCount: Number(form.winnerCount),
        drawAt: iso,
        minInvites: Number(form.minInvites || 0),
        description: form.description.trim(),
      });
      setShowCreate(false);
      setForm({
        prize: '',
        winnerCount: 1,
        drawAt: defaultDrawLocalValue(),
        minInvites: 0,
        description: '',
      });
      setGiveaways((prev) =>
        [res.giveaway, ...prev].sort((a, b) => Date.parse(a.drawAt || 0) - Date.parse(b.drawAt || 0)),
      );
      setSelectedId((prev) => prev || res.giveaway.id);
      setNotice(`Giveaway "${res.giveaway.prize}" added to the giveaway queue!`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function joinGiveaway(id) {
    if (busyId) return;
    setError('');
    setNotice('');
    setBusyId(id);
    try {
      const res = await request('giveaways', { action: 'join', id });
      setGiveaways((prev) => prev.map((g) => (g.id === res.giveaway.id ? res.giveaway : g)));
      setSelectedId(id);
      setNotice(`You joined "${res.giveaway.prize}"! Your name is now on the wheel.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  async function manageGiveaway(action, id) {
    if (busyId) return;
    setError('');
    setNotice('');
    setBusyId(action + ':' + id);
    try {
      const res = await request('giveaways', { action, id });
      if (action === 'delete') {
        setGiveaways((prev) => prev.filter((g) => g.id !== id));
        setNotice('Giveaway deleted.');
      } else if (res.giveaway) {
        setGiveaways((prev) => prev.map((g) => (g.id === res.giveaway.id ? res.giveaway : g)));
        if (action === 'reopen') {
          setSelectedId(res.giveaway.id);
          setWinnerBanner(null);
          setNotice(`Giveaway "${res.giveaway.prize}" reopened and added back to the queue!`);
        } else {
          setConfirmCancelId('');
          setNotice('Giveaway cancelled. You can click Redo / Reopen below anytime to restore it.');
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  if (loading) {
    return (
      <div className="empty" role="status">
        Loading giveaways…
      </div>
    );
  }

  const canManage = Boolean(viewer?.canManage);
  const openGiveaways = giveaways.filter((g) => g.status === 'open');
  const pastGiveaways = giveaways.filter((g) => g.status !== 'open');

  return (
    <section className="space-y-6">
      <div className="bar flex-wrap gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Gift size={22} className="text-[#ff777e]" /> Giveaways
          </h1>
          <p className="muted text-xs">
            Join live giveaways, invite friends to unlock requirements, and watch the live Spin the Wheel draw!
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {viewer?.authenticated && (
            <button
              type="button"
              className="btn"
              onClick={() => onNavigate?.('/referrals')}
              title="Open Refer & Invite tab"
            >
              <UserPlus size={15} className="text-emerald-300" />
              <span>
                My Invites: <b className="text-emerald-300">{viewer.inviteCount ?? 0}</b>
              </span>
            </button>
          )}
          {canManage && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setError('');
                setShowCreate(true);
              }}
            >
              <Plus size={16} /> Add Giveaway
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Refresh giveaways" onClick={load}>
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

      {/* Spin the Wheel Stage */}
      <div className="relife-card grid items-center gap-6 rounded-2xl border border-[#ff686e]/20 p-5 lg:grid-cols-[1fr_1.05fr] lg:p-7">
        <div className="flex flex-col items-center gap-4">
          <SpinWheelCanvas segments={liveWheelSegments} rotationDeg={rotation} spinning={spinning} />
          {canManage && selected?.status === 'open' && (
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                className="btn primary"
                disabled={spinning || busyId === 'spin' || selected.remainingPoolCount === 0}
                onClick={spinOfficial}
              >
                <RotateCw size={16} className={spinning ? 'animate-spin' : ''} />
                {spinning
                  ? 'Spinning…'
                  : selected.remainingPoolCount === 0
                    ? 'Waiting for participants…'
                    : `Spin & Pick Winner #${(selected.winners?.length || 0) + 1} of ${selected.winnerCount}`}
              </button>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-200">
              <Trophy size={13} /> Live Spin the Wheel
            </span>
            {giveaways.length > 1 && (
              <select
                aria-label="Select giveaway for wheel"
                className="field !w-auto !py-1.5 text-xs"
                value={selected?.id || ''}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setWinnerBanner(null);
                }}
              >
                {giveaways.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.prize} ({g.entryCount} joined)
                  </option>
                ))}
              </select>
            )}
          </div>

          {selected ? (
            <div className="space-y-3">
              <div>
                <h2 className="text-xl font-bold text-white">{selected.prize}</h2>
                {selected.description && (
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">{selected.description}</p>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="relife-subcard rounded-xl p-3">
                  <div className="text-lg font-bold tabular-nums text-white">{selected.entryCount}</div>
                  <div className="muted text-[11px]">Participants</div>
                </div>
                <div className="relife-subcard rounded-xl p-3">
                  <div className="text-lg font-bold tabular-nums text-amber-300">
                    {selected.winners?.length || 0}/{selected.winnerCount}
                  </div>
                  <div className="muted text-[11px]">Winners</div>
                </div>
                <div className="relife-subcard rounded-xl p-3">
                  <div className="text-lg font-bold tabular-nums text-cyan-300">
                    {selected.minInvites > 0 ? `${selected.minInvites}+` : 'Free'}
                  </div>
                  <div className="muted text-[11px]">Invites Req</div>
                </div>
              </div>
              <p className="flex items-center gap-2 text-xs text-zinc-300">
                <Calendar size={14} className="text-[#ff777e]" />
                <span>
                  Scheduled: <b>{dateTimeFmt.format(new Date(selected.drawAt))}</b>
                </span>
                {selected.status === 'open' && (
                  <span className="ml-auto font-semibold text-amber-300">
                    {formatCountdown(selected.drawAt, nowMs)}
                  </span>
                )}
              </p>

              {/* Participants currently on the wheel */}
              <div className="space-y-1.5 border-t border-white/10 pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-200">
                    On the Wheel ({liveWheelSegments.length})
                  </span>
                  {selected.minInvites > 0 && (
                    <span className="text-cyan-300">
                      Requires {selected.minInvites} {selected.minInvites === 1 ? 'invite' : 'invites'}
                    </span>
                  )}
                </div>
                {liveWheelSegments.length === 0 ? (
                  <p className="muted text-xs">
                    No participants yet — joined members’ names automatically appear on the wheel!
                  </p>
                ) : (
                  <div className="flex max-h-24 flex-wrap gap-1.5 overflow-auto">
                    {liveWheelSegments.map((entry) => (
                      <span
                        key={entry.id}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-zinc-100"
                      >
                        <ProfileAvatar src={entry.avatar} name={entry.name} size="sm" />
                        <span>{entry.name}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Direct Join button for the active wheel giveaway */}
              {selected.status === 'open' && (
                <div className="pt-1">
                  {!viewer?.authenticated ? (
                    <button type="button" className="btn primary w-full" onClick={onRequireAuth}>
                      Sign in to Join Giveaway
                    </button>
                  ) : selected.joined ? (
                    <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/10 py-2.5 text-sm font-semibold text-emerald-300">
                      <CheckCircle2 size={16} /> Joined — Your Name Is on the Wheel!
                    </div>
                  ) : (viewer?.inviteCount ?? 0) < selected.minInvites ? (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled className="btn flex-1 cursor-not-allowed opacity-60">
                        Need {selected.minInvites - (viewer?.inviteCount ?? 0)} more{' '}
                        {selected.minInvites - (viewer?.inviteCount ?? 0) === 1 ? 'invite' : 'invites'} to join
                      </button>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => onNavigate?.('/referrals')}
                      >
                        <UserPlus size={15} /> Get Invite Code
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn primary w-full"
                      disabled={busyId === selected.id}
                      onClick={() => joinGiveaway(selected.id)}
                    >
                      <Gift size={16} />
                      {busyId === selected.id ? 'Joining…' : 'Join Giveaway'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-white">No Active Giveaway Yet</h2>
              <p className="text-sm text-zinc-400">
                {canManage
                  ? 'Click "+ Add Giveaway" above to queue a giveaway. Only Staff and Owner can add and spin giveaways.'
                  : 'Waiting for Staff to queue the next giveaway. Invite friends in Refer & Invite so you are ready!'}
              </p>
            </div>
          )}

          {winnerBanner && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/40 bg-amber-400/15 p-4"
            >
              <div className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-400/25 text-amber-200">
                <Crown size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-amber-200">
                  Giveaway Winner!
                </div>
                <div className="truncate text-base font-bold text-white">{winnerBanner.winner?.name}</div>
                <div className="text-xs text-amber-100/80">Prize: {winnerBanner.prize}</div>
              </div>
            </div>
          )}

          {selected && selected.winners?.length > 0 && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="text-xs font-semibold text-amber-200">Drawn Winners</div>
              <div className="flex flex-wrap gap-2">
                {selected.winners.map((w, idx) => (
                  <div
                    key={w.id}
                    className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-100"
                  >
                    <Crown size={13} className="text-amber-300" />
                    <span>#{idx + 1}</span>
                    <ProfileTrigger profileId={w.id} name={w.name}>
                      <ProfileAvatar src={w.avatar} name={w.name} size="sm" />
                      <span>{w.name}</span>
                    </ProfileTrigger>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Giveaway Queue */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-white">
          Giveaway Queue <span className="muted">({openGiveaways.length})</span>
        </h2>

        {!openGiveaways.length ? (
          <div className="relife-card rounded-2xl p-8 text-center">
            <Gift size={30} className="mx-auto mb-2 text-zinc-500" />
            <p className="text-sm font-medium text-zinc-200">No open giveaways right now</p>
            <p className="muted mt-1 text-xs">
              {canManage
                ? 'Create a giveaway with prize, winner count, schedule, and invite requirements!'
                : 'Check back soon and build up your invites in the Refer & Invite tab.'}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {openGiveaways.map((g, queueIdx) => {
              const missing = Math.max(0, g.minInvites - (viewer?.inviteCount ?? 0));
              const isSelected = selected?.id === g.id;
              return (
                <article
                  key={g.id}
                  className={
                    'relife-card flex flex-col justify-between gap-4 rounded-2xl p-5 transition ' +
                    (isSelected ? 'border border-[#ff686e]/40' : '')
                  }
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="mb-1 inline-block rounded-md bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-300">
                          {queueIdx === 0 ? 'Next Draw · #1 in Queue' : `Queued #${queueIdx + 1}`}
                        </span>
                        <h3 className="text-lg font-bold text-white">{g.prize}</h3>
                        <p className="muted text-xs">Hosted by {g.createdBy?.name || 'Staff'}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-400/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                        Open
                      </span>
                    </div>

                    {g.description && <p className="text-xs leading-relaxed text-zinc-300">{g.description}</p>}

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] px-2.5 py-1 text-zinc-200">
                        <Trophy size={13} className="text-amber-300" />
                        {g.winnerCount} {g.winnerCount === 1 ? 'Winner' : 'Winners'}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] px-2.5 py-1 text-zinc-200">
                        <Users size={13} className="text-cyan-300" />
                        {g.entryCount} Joined
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] px-2.5 py-1 text-zinc-200">
                        <Clock size={13} className="text-[#ff777e]" />
                        {formatCountdown(g.drawAt, nowMs)}
                      </span>
                    </div>

                    <div className="relife-subcard flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs">
                      <span className="muted">Requirement</span>
                      {g.minInvites > 0 ? (
                        <span className={missing > 0 ? 'font-semibold text-amber-300' : 'font-semibold text-emerald-300'}>
                          {g.minInvites} {g.minInvites === 1 ? 'Invite' : 'Invites'} required
                          {viewer?.authenticated && ` (You: ${viewer.inviteCount ?? 0}/${g.minInvites})`}
                        </span>
                      ) : (
                        <span className="font-semibold text-emerald-300">Open to everyone (0 invites)</span>
                      )}
                    </div>

                    <div className="muted flex items-center gap-1.5 text-[11px]">
                      <Calendar size={12} /> Draw schedule: {dateTimeFmt.format(new Date(g.drawAt))}
                    </div>
                  </div>

                  {/* Below Join Button & Staff Controls */}
                  <div className="space-y-2 border-t border-white/10 pt-3">
                    {!viewer?.authenticated ? (
                      <button type="button" className="btn primary w-full" onClick={onRequireAuth}>
                        Sign in to Join Giveaway
                      </button>
                    ) : g.joined ? (
                      <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/10 py-2.5 text-sm font-semibold text-emerald-300">
                        <CheckCircle2 size={16} /> Joined — You’re on the Wheel!
                      </div>
                    ) : missing > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled className="btn flex-1 cursor-not-allowed opacity-60">
                          Need {missing} more {missing === 1 ? 'invite' : 'invites'}
                        </button>
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => onNavigate?.('/referrals')}
                        >
                          <UserPlus size={15} /> Invite Friends
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn primary w-full"
                        disabled={busyId === g.id}
                        onClick={() => joinGiveaway(g.id)}
                      >
                        <Gift size={16} />
                        {busyId === g.id ? 'Joining…' : 'Join Giveaway'}
                      </button>
                    )}

                    {canManage && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          className="btn flex-1 text-xs"
                          onClick={() => {
                            setSelectedId(g.id);
                            setWinnerBanner(null);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        >
                          <RotateCw size={14} /> Load on Wheel
                        </button>
                        {confirmCancelId === g.id ? (
                          <button
                            type="button"
                            className="btn error text-xs"
                            disabled={!!busyId}
                            onClick={() => manageGiveaway('cancel', g.id)}
                          >
                            <XCircle size={14} /> Confirm Cancel?
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn plain error text-xs"
                            disabled={!!busyId}
                            onClick={() => setConfirmCancelId(g.id)}
                          >
                            <XCircle size={14} /> Cancel
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn plain error text-xs"
                          disabled={!!busyId}
                          onClick={() => manageGiveaway('delete', g.id)}
                          aria-label="Delete giveaway"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Past Giveaways */}
      {pastGiveaways.length > 0 && (
        <div className="space-y-3 border-t border-white/10 pt-5">
          <h2 className="text-sm font-semibold text-white">
            Past Giveaways <span className="muted">({pastGiveaways.length})</span>
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {pastGiveaways.map((g) => (
              <article key={g.id} className="relife-card space-y-3 rounded-2xl p-4 opacity-90">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-white">{g.prize}</h3>
                    <p className="muted text-xs">
                      {dateTimeFmt.format(new Date(g.drawAt))} · {g.entryCount} entries
                    </p>
                  </div>
                  <span
                    className={
                      'rounded-full px-2.5 py-0.5 text-[11px] font-semibold ' +
                      (g.status === 'completed'
                        ? 'bg-amber-400/15 text-amber-300'
                        : 'bg-white/10 text-zinc-400')
                    }
                  >
                    {g.status === 'completed' ? 'Completed' : 'Cancelled'}
                  </span>
                </div>
                {g.winners?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {g.winners.map((w, idx) => (
                      <span
                        key={w.id}
                        className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-200"
                      >
                        <Crown size={12} className="text-amber-300" /> #{idx + 1} {w.name}
                      </span>
                    ))}
                  </div>
                )}
                {canManage && (
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      className="btn primary text-xs"
                      disabled={!!busyId}
                      onClick={() => manageGiveaway('reopen', g.id)}
                    >
                      <RotateCcw size={14} />
                      {g.status === 'cancelled' ? 'Redo / Reopen' : 'Redo Giveaway'}
                    </button>
                    <button
                      type="button"
                      className="btn plain error text-xs"
                      disabled={!!busyId}
                      onClick={() => manageGiveaway('delete', g.id)}
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Create Giveaway Modal (Staff & Owner) */}
      {showCreate && canManage && (
        <Dialog title="Add Giveaway" close={() => setShowCreate(false)} busy={busyId === 'create'}>
          <form className="editor" onSubmit={createGiveaway}>
            <label className="block space-y-1.5 text-sm">
              <span>Prize *</span>
              <input
                className="field"
                required
                minLength={2}
                maxLength={140}
                placeholder="e.g. 1x 30-Day ReLife Key or ₱500 GCash"
                value={form.prize}
                onChange={(e) => setForm((p) => ({ ...p, prize: e.target.value }))}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm">
                <span>Number of Winners *</span>
                <input
                  className="field"
                  type="number"
                  required
                  min={1}
                  max={20}
                  value={form.winnerCount}
                  onChange={(e) => setForm((p) => ({ ...p, winnerCount: e.target.value }))}
                />
              </label>

              <label className="block space-y-1.5 text-sm">
                <span>Schedule Date & Time *</span>
                <input
                  className="field"
                  type="datetime-local"
                  required
                  value={form.drawAt}
                  onChange={(e) => setForm((p) => ({ ...p, drawAt: e.target.value }))}
                />
              </label>
            </div>

            <div className="relife-subcard space-y-2 rounded-xl border border-cyan-400/20 p-3.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                Requirements to Join
              </div>
              <label className="block space-y-1.5 text-sm">
                <span>Minimum Invites Required (0 = open to everyone)</span>
                <input
                  className="field"
                  type="number"
                  min={0}
                  max={500}
                  value={form.minInvites}
                  onChange={(e) => setForm((p) => ({ ...p, minInvites: e.target.value }))}
                />
              </label>
            </div>

            <label className="block space-y-1.5 text-sm">
              <span>
                Details / Extra Notes <span className="muted">(optional)</span>
              </span>
              <textarea
                className="field"
                rows={3}
                maxLength={500}
                placeholder="Rules, how winners claim prizes, etc."
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              />
            </label>

            <div className="form-actions">
              <button
                type="button"
                className="btn"
                disabled={busyId === 'create'}
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn primary" disabled={busyId === 'create'}>
                <Gift size={16} />
                {busyId === 'create' ? 'Creating…' : 'Create Giveaway'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
