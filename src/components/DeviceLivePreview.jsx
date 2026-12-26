import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Maximize2,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { request } from '../lib/api.js';

const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // Auto-sleep after 5 min idle to keep cloud phone cool

export default function DeviceLivePreview({ licenseKey, deviceLabel, onClose }) {
  const [connState, setConnState] = useState('authorizing'); // authorizing | connecting | waiting | live | paused | error
  const [errorMsg, setErrorMsg] = useState('');
  const [deviceOnline, setDeviceOnline] = useState(false);
  const [liveDeviceLabel, setLiveDeviceLabel] = useState(deviceLabel || 'Cloud Phone');
  const [clones, setClones] = useState([]);
  const [frames, setFrames] = useState({}); // pkg -> { url, slot, label, username, status, gameName, ts }
  const [focusPkg, setFocusPkg] = useState('');
  const [fps, setFps] = useState(0);

  const wsRef = useRef(null);
  const frameUrlsRef = useRef(new Map());
  const frameCounterRef = useRef(0);
  const lastActivityRef = useRef(Date.now());
  const [reconnectTick, setReconnectTick] = useState(0);

  function revokeAllUrls() {
    for (const url of frameUrlsRef.current.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
    frameUrlsRef.current.clear();
  }

  function closeSocket() {
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try {
        ws.close(1000, 'Viewer closed');
      } catch {
        // ignore
      }
    }
  }

  function sendFocus(pkg) {
    lastActivityRef.current = Date.now();
    setFocusPkg(pkg);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ cmd: 'focus', pkg }));
      } catch {
        // ignore
      }
    }
  }

  useEffect(() => {
    let cancelled = false;
    let pingTimer = null;
    let fpsTimer = null;
    let idleTimer = null;
    lastActivityRef.current = Date.now();

    async function connect() {
      setConnState('authorizing');
      setErrorMsg('');
      setDeviceOnline(false);
      setFps(0);
      frameCounterRef.current = 0;

      // 1 single Vercel call to authorize THIS dedicated key -> then 0 Vercel cost while streaming!
      let auth;
      try {
        auth = await request('me', { action: 'getLiveWatchToken', key: licenseKey });
        if (!auth?.ok || !auth.relayUrl || !auth.token) {
          throw new Error(auth?.error || 'Could not initialize live preview.');
        }
      } catch (err) {
        if (!cancelled) {
          setConnState('error');
          setErrorMsg(err.message || 'Live preview unavailable.');
        }
        return;
      }

      if (cancelled) return;
      if (auth.deviceLabel) setLiveDeviceLabel(auth.deviceLabel);
      setConnState('connecting');

      const wsUrl = `${auth.relayUrl.replace(/\/+$/, '')}/ws/view?token=${encodeURIComponent(auth.token)}`;
      let ws;
      try {
        ws = new WebSocket(wsUrl);
        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;
      } catch {
        setConnState('error');
        setErrorMsg('Could not open WebSocket connection to live relay.');
        return;
      }

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        setConnState('waiting');
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ cmd: 'ping' }));
            } catch {
              // ignore
            }
          }
        }, 20000);
        fpsTimer = setInterval(() => {
          setFps(Math.round((frameCounterRef.current / 2) * 10) / 10);
          frameCounterRef.current = 0;
        }, 2000);
        idleTimer = setInterval(() => {
          if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
            closeSocket();
            setConnState('paused');
          }
        }, 10000);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        if (typeof event.data === 'string') {
          let msg;
          try {
            msg = JSON.parse(event.data);
          } catch {
            return;
          }
          if (msg.type === 'status' || msg.type === 'clones') {
            const online = Boolean(msg.online);
            setDeviceOnline(online);
            if (msg.deviceLabel) setLiveDeviceLabel(msg.deviceLabel);
            if (Array.isArray(msg.clones)) setClones(msg.clones);
            setConnState(online ? 'live' : 'waiting');
          }
          return;
        }

        // Binary live video frame: [4-byte BE uint32 headerLen][UTF-8 JSON header][JPEG bytes]
        if (event.data instanceof ArrayBuffer && event.data.byteLength > 8) {
          const view = new DataView(event.data);
          const headerLen = view.getUint32(0, false);
          if (headerLen <= 0 || headerLen > 4096 || 4 + headerLen >= event.data.byteLength) return;
          const headerBytes = new Uint8Array(event.data, 4, headerLen);
          let meta;
          try {
            meta = JSON.parse(new TextDecoder().decode(headerBytes));
          } catch {
            return;
          }
          const pkg = String(meta.pkg || 'screen');
          const jpegBytes = new Uint8Array(event.data, 4 + headerLen);
          const blob = new Blob([jpegBytes], { type: 'image/jpeg' });
          const nextUrl = URL.createObjectURL(blob);
          const prevUrl = frameUrlsRef.current.get(pkg);
          if (prevUrl) {
            try {
              URL.revokeObjectURL(prevUrl);
            } catch {
              // ignore
            }
          }
          frameUrlsRef.current.set(pkg, nextUrl);
          frameCounterRef.current += 1;
          setDeviceOnline(true);
          setConnState('live');
          setFrames((prev) => ({
            ...prev,
            [pkg]: {
              url: nextUrl,
              pkg,
              slot: Number(meta.slot || 0),
              label: meta.label || pkg,
              username: meta.username || '',
              status: meta.status || 'LIVE',
              gameName: meta.gameName || '',
              w: Number(meta.w || 0),
              h: Number(meta.h || 0),
              ts: Date.now(),
            },
          }));
        }
      };

      ws.onerror = () => {
        if (!cancelled) {
          setConnState('error');
          setErrorMsg('Live relay unreachable right now. Make sure the ReLife Bot relay is running.');
        }
      };

      ws.onclose = (ev) => {
        if (pingTimer) clearInterval(pingTimer);
        if (fpsTimer) clearInterval(fpsTimer);
        if (idleTimer) clearInterval(idleTimer);
        if (cancelled) return;
        if (ev.code === 4004) {
          setConnState('paused');
        } else if (ev.code === 4001) {
          setConnState('error');
          setErrorMsg('Live preview authorization expired. Tap Reconnect to continue.');
        } else if (connState !== 'paused' && connState !== 'error') {
          setConnState('paused');
        }
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (pingTimer) clearInterval(pingTimer);
      if (fpsTimer) clearInterval(fpsTimer);
      if (idleTimer) clearInterval(idleTimer);
      closeSocket();
      revokeAllUrls();
    };
  }, [licenseKey, reconnectTick]);

  // Merge clone list + received live frames so every running clone renders in slot order
  const tileMap = new Map();
  for (const c of clones) {
    if (!c?.pkg) continue;
    tileMap.set(c.pkg, {
      pkg: c.pkg,
      slot: Number(c.slot || 0),
      label: c.label || c.pkg,
      username: c.username || '',
      status: c.status || 'RUNNING',
      gameName: c.gameName || '',
      url: frames[c.pkg]?.url || '',
    });
  }
  for (const f of Object.values(frames)) {
    const existing = tileMap.get(f.pkg) || {};
    tileMap.set(f.pkg, {
      ...existing,
      ...f,
      username: f.username || existing.username || '',
      gameName: f.gameName || existing.gameName || '',
      label: f.label || existing.label || f.pkg,
    });
  }
  const tiles = Array.from(tileMap.values()).sort((a, b) => (a.slot || 99) - (b.slot || 99));
  const focusedTile = focusPkg ? tiles.find((t) => t.pkg === focusPkg) || frames[focusPkg] : null;

  return (
    <div
      className="space-y-3 rounded-2xl border border-cyan-400/25 bg-[#0c0e14]/95 p-3.5 shadow-xl"
      onClick={() => {
        lastActivityRef.current = Date.now();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ' +
              (connState === 'live' && deviceOnline
                ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200'
                : connState === 'error'
                  ? 'border-rose-400/40 bg-rose-400/15 text-rose-200'
                  : 'border-amber-300/35 bg-amber-400/15 text-amber-200')
            }
          >
            <Radio size={12} className={connState === 'live' && deviceOnline ? 'animate-pulse' : ''} />
            {connState === 'live' && deviceOnline
              ? `Live${fps > 0 ? ` · ${fps} FPS` : ''}`
              : connState === 'authorizing'
                ? 'Authorizing…'
                : connState === 'connecting'
                  ? 'Connecting…'
                  : connState === 'paused'
                    ? 'Paused'
                    : connState === 'error'
                      ? 'Disconnected'
                      : 'Waiting for device'}
          </span>
          <span className="truncate text-xs font-semibold text-white">{liveDeviceLabel}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className="hidden items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-zinc-400 sm:inline-flex"
            title="Private to your dedicated key only — streams via direct relay"
          >
            <ShieldCheck size={11} className="text-cyan-300" /> Private Key Stream
          </span>
          {focusPkg && (
            <button
              type="button"
              className="btn !min-h-8 !px-2.5 text-xs"
              onClick={() => sendFocus('')}
            >
              <ArrowLeft size={13} /> All Clones
            </button>
          )}
          <button
            type="button"
            className="btn !min-h-8 !px-2.5 text-xs"
            onClick={() => setReconnectTick((t) => t + 1)}
            title="Reconnect live stream"
          >
            <RefreshCw size={13} />
          </button>
          <button
            type="button"
            className="btn !min-h-8 !px-2.5 text-xs text-rose-200"
            onClick={() => {
              closeSocket();
              onClose?.();
            }}
            aria-label="Close live preview"
          >
            <X size={14} /> Close
          </button>
        </div>
      </div>

      {connState === 'error' ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-rose-400/20 bg-rose-500/[0.06] px-4 py-7 text-center">
          <WifiOff size={24} className="text-rose-300" />
          <p className="text-xs font-medium text-rose-200">{errorMsg}</p>
          <button
            type="button"
            className="btn primary !min-h-9 text-xs"
            onClick={() => setReconnectTick((t) => t + 1)}
          >
            <RefreshCw size={14} /> Reconnect
          </button>
        </div>
      ) : connState === 'paused' ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-white/10 bg-black/30 px-4 py-7 text-center">
          <Smartphone size={24} className="text-zinc-400" />
          <p className="text-xs text-zinc-300">Live preview paused to keep your cloud phone cool &amp; lag-free.</p>
          <button
            type="button"
            className="btn primary !min-h-9 text-xs"
            onClick={() => setReconnectTick((t) => t + 1)}
          >
            <Radio size={14} /> Resume Live Preview
          </button>
        </div>
      ) : !deviceOnline ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/30 px-4 py-8 text-center">
          <Smartphone size={26} className="text-cyan-300/80" />
          <p className="text-sm font-semibold text-white">Waiting for your Cloud Phone…</p>
          <p className="max-w-sm text-xs leading-5 text-zinc-400">
            Open the updated <b>ReLife</b> app on your cloud phone linked to this key. Live preview will appear here
            automatically the moment it connects — no UGPhone needed.
          </p>
        </div>
      ) : focusPkg && focusedTile ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">
              {focusedTile.slot > 0 ? `#${focusedTile.slot} · ` : ''}
              {focusedTile.username ? `@${focusedTile.username}` : focusedTile.label}
            </span>
            <span className="text-cyan-300">{focusedTile.gameName || focusedTile.status}</span>
          </div>
          <div className="overflow-hidden rounded-xl border border-white/15 bg-black">
            {focusedTile.url ? (
              <img
                src={focusedTile.url}
                alt={focusedTile.label}
                className="mx-auto max-h-[65dvh] w-full object-contain"
              />
            ) : (
              <div className="grid h-56 place-items-center text-xs text-zinc-400">Loading high-FPS live feed…</div>
            )}
          </div>
        </div>
      ) : tiles.length > 0 ? (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {tiles.map((tile) => (
            <button
              key={tile.pkg}
              type="button"
              onClick={() => sendFocus(tile.pkg)}
              className="group overflow-hidden rounded-xl border border-white/12 bg-black/50 text-left transition hover:border-cyan-400/50"
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs">
                <span className="truncate font-semibold text-white">
                  {tile.slot > 0 && <span className="mr-1 text-emerald-300">#{tile.slot}</span>}
                  {tile.username ? `@${tile.username}` : tile.label}
                </span>
                <Maximize2 size={13} className="shrink-0 text-zinc-400 group-hover:text-cyan-300" />
              </div>
              <div className="relative aspect-video w-full bg-black">
                {tile.url ? (
                  <img src={tile.url} alt={tile.label} className="h-full w-full object-contain" />
                ) : (
                  <div className="grid h-full place-items-center text-[11px] text-zinc-500">
                    Waiting for live frame…
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-2.5 py-1 text-[11px] text-zinc-400">
                <span className="truncate text-emerald-300">
                  ● {tile.gameName || tile.status || 'Live'}
                </span>
                <span className="shrink-0 text-[10px] text-zinc-500">Tap to focus</span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid h-44 place-items-center rounded-xl border border-white/10 bg-black/30 text-center text-xs text-zinc-400">
          Connected to {liveDeviceLabel} — waiting for live frames…
        </div>
      )}
    </div>
  );
}
