import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Maximize2, Radio, RefreshCw, Smartphone, WifiOff, X } from 'lucide-react';
import { request } from '../lib/api.js';
import { startLiveViewer } from '../lib/liveViewer.js';

const phases = {
  authorizing: 'Checking access…',
  connecting: 'Connecting…',
  waiting: 'Waiting for device',
  connected: 'Connected',
  retrying: 'Reconnecting…',
  paused: 'Paused',
  error: 'Disconnected',
  live: 'Live',
};

// The image owns its URL for exactly as long as it is mounted and displaying
// that frame. Skipped React renders never allocate an unused object URL.
function Frame({ tile, className }) {
  const ref = useRef(null);
  useEffect(() => {
    const url = URL.createObjectURL(tile.image);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [tile.image]);
  return <img ref={ref} alt={tile.label} className={className} />;
}

export default function DeviceLivePreview({ licenseKey, deviceLabel, onClose }) {
  const [view, setView] = useState({ phase: 'authorizing', tiles: [] });
  const [attempt, setAttempt] = useState(0);
  const viewer = useRef(null);
  const { phase, error, tiles, focusPkg } = view;
  const focused = tiles.find((tile) => tile.pkg === focusPkg);

  useEffect(() => {
    const live = startLiveViewer({
      authorize: (signal) => request('me', { action: 'getLiveWatchToken', key: licenseKey }, signal),
      exchange: (body, signal) => request('live-preview', { ...body, key: licenseKey }, signal),
      onChange: setView,
    });
    const pauseWhenHidden = () => { if (document.hidden) live.pause(); };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    viewer.current = live;
    return () => {
      document.removeEventListener('visibilitychange', pauseWhenHidden);
      live.close();
      viewer.current = null;
    };
  }, [licenseKey, attempt]);

  useEffect(() => {
    if (phase !== 'error' || !error?.includes('preview server')) return;
    const check = new AbortController();
    request('config?preview=health', null, check.signal).then((status) => {
      if (check.signal.aborted || !['unreachable', 'unconfigured'].includes(status.preview)) return;
      setView((old) => old.phase === 'error'
        ? { ...old, error: 'The Live Preview relay is offline. Please retry when it reconnects.' }
        : old);
    }).catch(() => {});
    return () => check.abort();
  }, [phase, error]);

  function reconnect() {
    setView({ phase: 'authorizing', tiles: [] });
    setAttempt((n) => n + 1);
  }

  return (
    <section
      aria-label="Live preview"
      className="min-w-0 space-y-3 rounded-2xl border border-cyan-400/25 bg-[#0c0e14]/95 p-3"
      onClick={() => viewer.current?.activity()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span role="status" className={`inline-flex shrink-0 items-center gap-1 text-xs font-bold ${
            phase === 'live' ? 'text-emerald-300' : phase === 'error' ? 'text-rose-300' : 'text-cyan-200'
          }`}>
            <Radio size={14} /> {phases[phase]}
          </span>
          <span className="truncate text-xs font-semibold text-white">{view.deviceLabel || deviceLabel}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {focused && (
            <button type="button" className="btn !min-h-9 !px-2.5 text-xs" onClick={() => viewer.current?.focus('')}>
              <ArrowLeft size={14} /> All clones
            </button>
          )}
          <button type="button" className="btn !min-h-9 !px-2.5" onClick={reconnect} aria-label="Reconnect live stream">
            <RefreshCw size={14} />
          </button>
          <button type="button" className="btn !min-h-9 !px-2.5 text-xs" onClick={onClose} aria-label="Close live preview">
            <X size={14} /> Close
          </button>
        </div>
      </div>
      {phase === 'error' || phase === 'paused' ? (
        <div className="grid justify-items-center gap-3 rounded-xl bg-black/30 px-3 py-6 text-center text-xs">
          {phase === 'error' && <WifiOff size={22} className="text-rose-300" />}
          <p>{error || 'Preview paused while you were away.'}</p>
          <button type="button" className="btn primary !min-h-9 text-xs" onClick={reconnect}>
            {phase === 'paused' ? 'Resume preview' : 'Reconnect'}
          </button>
        </div>
      ) : !tiles.length ? (
        <div className="grid justify-items-center gap-2 rounded-xl bg-black/30 px-3 py-7 text-center text-xs leading-5 text-zinc-300">
          <Smartphone size={24} className="text-cyan-300" />
          <p>{phase === 'connected'
            ? 'Device connected. Open a Roblox clone in the Cloner’s Live Dashboard to see it here.'
            : phase === 'waiting'
              ? 'Turn on Web preview in the updated Cloner’s Live Dashboard on your linked phone.'
              : phase === 'retrying'
                ? error
                : 'Connecting to your private preview…'}</p>
        </div>
      ) : (
        <div className={focused || tiles.length === 1 ? '' : 'grid gap-2.5 sm:grid-cols-2'}>
          {(focused ? [focused] : tiles).map((tile) => (
            <button
              type="button"
              key={tile.pkg}
              aria-label={focused ? 'Return to all clones' : `Focus ${tile.label}`}
              onClick={() => viewer.current?.focus(focused ? '' : tile.pkg)}
              className="block w-full min-w-0 overflow-hidden rounded-xl border border-white/10 bg-black text-left hover:border-cyan-400/50"
            >
              <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.05] p-2 text-xs">
                <span className="truncate font-semibold text-white">
                  {tile.slot > 0 && <span className="mr-1 text-emerald-300">#{tile.slot}</span>}
                  {tile.username ? `@${tile.username}` : tile.label}
                </span>
                {!focused && <Maximize2 size={13} className="shrink-0 text-zinc-400" />}
              </div>
              {tile.image ? (
                <Frame tile={tile} className={focused
                  ? 'mx-auto max-h-[65dvh] w-full object-contain'
                  : 'aspect-video w-full object-contain'} />
              ) : (
                <div className="grid aspect-video place-items-center text-xs text-zinc-400">Waiting for game…</div>
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
