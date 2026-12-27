import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  Radio,
  Webhook,
} from 'lucide-react';
import { request } from '../lib/api';
import Dialog from './Dialog';

const fullStamp = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatSentAgo(iso, nowMs = Date.now()) {
  const ts = Date.parse(iso || '');
  if (!Number.isFinite(ts) || ts <= 0) return 'Sent recently';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'Sent just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Sent ${mins} min${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Sent ${hrs} hr${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `Sent ${days} day${days === 1 ? '' : 's'} ago`;
}

function renderDiscordText(raw) {
  const text = String(raw || '');
  if (!text) return null;
  // Parse simple Discord markdown safely into React nodes: code blocks, inline code, bold, URLs
  const tokens = [];
  const regex = /(```[\s\S]*?```|`[^`\n]+`|\*\*[^*\n]+\*\*|https?:\/\/[^\s<>)]+)/g;
  let last = 0;
  let m;
  let key = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) tokens.push(text.slice(last, m.index));
    const part = m[0];
    if (part.startsWith('```') && part.endsWith('```')) {
      const inner = part.slice(3, -3).replace(/^[a-z0-9_-]+\n/i, '');
      tokens.push(
        <pre
          key={key++}
          className="my-1.5 overflow-x-auto rounded-lg border border-white/10 bg-black/45 p-2 font-mono text-[11.5px] text-zinc-200"
        >
          {inner}
        </pre>,
      );
    } else if (part.startsWith('`') && part.endsWith('`')) {
      tokens.push(
        <code key={key++} className="rounded bg-black/45 px-1.5 py-0.5 font-mono text-[11.5px] text-cyan-200">
          {part.slice(1, -1)}
        </code>,
      );
    } else if (part.startsWith('**') && part.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>,
      );
    } else if (/^https?:\/\//i.test(part)) {
      tokens.push(
        <a
          key={key++}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-cyan-300 underline decoration-cyan-400/50 hover:text-cyan-200"
        >
          {part}
        </a>,
      );
    }
    last = m.index + part.length;
  }
  if (last < text.length) tokens.push(text.slice(last));
  return tokens;
}

function DiscordEmbedCard({ embed, onZoom }) {
  const accent = embed.color && /^#[0-9a-f]{6}$/i.test(embed.color) ? embed.color : '#5865F2';
  const fields = Array.isArray(embed.fields) ? embed.fields : [];
  return (
    <div
      className="mt-2 overflow-hidden rounded-xl border border-white/10 bg-[#1c1f29]/95 shadow-sm"
      style={{ borderLeft: `4px solid ${accent}` }}
    >
      <div className="flex items-start gap-3 p-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          {embed.author?.name && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              {embed.author.iconUrl && (
                <img src={embed.author.iconUrl} alt="" className="size-4 rounded-full object-cover" />
              )}
              {embed.author.url ? (
                <a
                  href={embed.author.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  {embed.author.name}
                </a>
              ) : (
                <span>{embed.author.name}</span>
              )}
            </div>
          )}
          {embed.title && (
            <div className="text-[13.5px] font-semibold leading-snug text-white">
              {embed.url ? (
                <a
                  href={embed.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                >
                  {embed.title}
                  <ExternalLink size={12} />
                </a>
              ) : (
                embed.title
              )}
            </div>
          )}
          {embed.description && (
            <div className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-200/95">
              {renderDiscordText(embed.description)}
            </div>
          )}
          {fields.length > 0 && (
            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
              {fields.map((f, i) => (
                <div
                  key={i}
                  className={
                    f.inline
                      ? 'min-w-0 rounded-lg bg-white/[0.03] px-2.5 py-1.5'
                      : 'min-w-0 rounded-lg bg-white/[0.03] px-2.5 py-1.5 sm:col-span-3'
                  }
                >
                  {f.name && <div className="text-[11px] font-semibold text-zinc-300">{renderDiscordText(f.name)}</div>}
                  {f.value && (
                    <div className="mt-0.5 whitespace-pre-wrap text-xs text-zinc-100">
                      {renderDiscordText(f.value)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        {embed.thumbnailUrl && (
          <button
            type="button"
            className="shrink-0 cursor-zoom-in"
            onClick={() => onZoom(embed.thumbnailUrl, embed.title || 'Webhook thumbnail')}
          >
            <img
              src={embed.thumbnailUrl}
              alt=""
              className="size-16 rounded-lg border border-white/10 object-cover"
            />
          </button>
        )}
      </div>
      {embed.imageUrl && (
        <div className="px-3 pb-3">
          <button
            type="button"
            className="block cursor-zoom-in"
            onClick={() => onZoom(embed.imageUrl, embed.title || 'Webhook image')}
          >
            <img
              src={embed.imageUrl}
              alt=""
              className="max-h-64 max-w-full rounded-lg border border-white/10 object-contain"
            />
          </button>
        </div>
      )}
      {(embed.footer?.text || embed.timestamp) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] bg-black/20 px-3 py-1.5 text-[10.5px] text-zinc-400">
          {embed.footer?.iconUrl && (
            <img src={embed.footer.iconUrl} alt="" className="size-3.5 rounded-full object-cover" />
          )}
          {embed.footer?.text && <span>{embed.footer.text}</span>}
          {embed.footer?.text && embed.timestamp && <span>•</span>}
          {embed.timestamp && <span>{fullStamp.format(new Date(embed.timestamp))}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * Helper used both by the Create Webhook button and DealWebhookPanel:
 * Gets a signed per-deal HMAC token from Vercel ONCE, then calls Bot-Hosting.net directly
 * so Discord webhook creation & live message streaming cost ZERO ongoing Vercel invocations.
 */
export async function createDedicatedDealWebhook(dealId) {
  const grant = await request('deals', { action: 'webhookToken', id: dealId });
  const resp = await fetch(`${grant.httpUrl}/webhook/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Token': grant.token,
    },
    body: JSON.stringify({}),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.ok) {
    throw new Error(data.error || `Webhook creation failed (HTTP ${resp.status}).`);
  }
  // Record lightweight hasWebhook flag on the deal so the Buyer immediately sees the Webhook tab
  const updated = await request('deals', {
    action: 'markWebhook',
    id: dealId,
    created: true,
    channelId: data.channelId || '',
  });
  return { deal: updated.deal, webhook: data, grant };
}

export async function closeDedicatedDealWebhook(dealId) {
  try {
    const grant = await request('deals', { action: 'webhookToken', id: dealId });
    if (!grant?.canManage || !grant?.httpUrl) return;
    await fetch(`${grant.httpUrl}/webhook/delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Token': grant.token,
      },
      body: JSON.stringify({}),
    });
  } catch {
    // Best-effort cleanup; never blocks deal completion/cancellation
  }
}

export default function DealWebhookPanel({
  deal,
  onDealUpdated,
  onNewMessage,
  initialWebhookUrl = '',
}) {
  const [status, setStatus] = useState('connecting'); // connecting | live | offline | error
  const [error, setError] = useState('');
  const [exists, setExists] = useState(Boolean(deal.hasWebhook));
  const [closed, setClosed] = useState(false);
  const [channelId, setChannelId] = useState(deal.webhookChannelId || '');
  const [webhookUrl, setWebhookUrl] = useState(initialWebhookUrl || '');
  const [messages, setMessages] = useState([]);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [zoomImg, setZoomImg] = useState(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const logRef = useRef(null);
  const wsRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    if (initialWebhookUrl) setWebhookUrl(initialWebhookUrl);
  }, [initialWebhookUrl]);

  // Tick relative timestamps ("Sent 1 min ago") locally every 20s with ZERO network calls
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);

  const connect = useCallback(async () => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setStatus('connecting');
    setError('');
    try {
      const grant = await request('deals', { action: 'webhookToken', id: deal.id });
      if (!mountedRef.current) return;
      const ws = new WebSocket(`${grant.wsUrl}/ws/webhook?token=${encodeURIComponent(grant.token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (mountedRef.current) setStatus('live');
      };

      ws.onmessage = (ev) => {
        if (!mountedRef.current) return;
        let data = null;
        try {
          data = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (!data || typeof data !== 'object') return;
        if (data.type === 'init') {
          setExists(Boolean(data.exists));
          setClosed(Boolean(data.closed));
          if (data.channelId) setChannelId(String(data.channelId));
          if (data.webhookUrl && deal.canManageWebhook) setWebhookUrl(String(data.webhookUrl));
          if (Array.isArray(data.messages)) setMessages(data.messages);
          setStatus('live');
        } else if (data.type === 'ready') {
          setExists(true);
          setClosed(false);
          if (data.channelId) setChannelId(String(data.channelId));
        } else if (data.type === 'closed') {
          setClosed(true);
          setWebhookUrl('');
        } else if (data.type === 'message' && data.message) {
          setExists(true);
          setMessages((prev) => {
            if (prev.some((m) => m.id === data.message.id)) return prev;
            return [...prev.slice(-49), data.message];
          });
          setNowMs(Date.now());
          onNewMessage?.(data.message);
        }
      };

      ws.onerror = () => {
        if (mountedRef.current) setStatus('offline');
      };

      ws.onclose = () => {
        if (mountedRef.current && wsRef.current === ws) {
          setStatus('offline');
        }
      };
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err.message || 'Could not connect to webhook relay.');
      setStatus('error');
    }
  }, [deal.id, deal.canManageWebhook, onNewMessage]);

  useEffect(() => {
    mountedRef.current = true;
    connect();
    return () => {
      mountedRef.current = false;
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [connect, reconnectNonce]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages.length]);

  async function handleCreate() {
    if (creating) return;
    setCreating(true);
    setError('');
    try {
      const res = await createDedicatedDealWebhook(deal.id);
      if (!mountedRef.current) return;
      setExists(true);
      setClosed(false);
      setChannelId(res.webhook.channelId || '');
      setWebhookUrl(res.webhook.webhookUrl || '');
      if (Array.isArray(res.webhook.messages)) setMessages(res.webhook.messages);
      onDealUpdated?.(res.deal);
      if (status !== 'live') setReconnectNonce((n) => n + 1);
    } catch (err) {
      if (mountedRef.current) setError(err.message || 'Failed to create webhook.');
    } finally {
      if (mountedRef.current) setCreating(false);
    }
  }

  async function copyUrl() {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  const latestMsg = useMemo(() => (messages.length ? messages[messages.length - 1] : null), [messages]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-black/20 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span
            className={
              status === 'live'
                ? 'inline-flex items-center gap-1.5 font-semibold text-emerald-300'
                : status === 'connecting'
                  ? 'inline-flex items-center gap-1.5 text-amber-300'
                  : 'inline-flex items-center gap-1.5 text-zinc-400'
            }
          >
            <Radio size={13} className={status === 'live' ? 'animate-pulse' : ''} />
            {status === 'live'
              ? closed
                ? 'Webhook closed'
                : 'Live relay'
              : status === 'connecting'
                ? 'Connecting…'
                : 'Disconnected'}
          </span>
          {latestMsg && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] text-zinc-200">
              <Clock size={11} className="text-cyan-300" />
              Latest: {formatSentAgo(latestMsg.createdAt, nowMs)}
            </span>
          )}
        </div>
        <button
          type="button"
          className="link text-xs"
          onClick={() => setReconnectNonce((n) => n + 1)}
          title="Reconnect webhook live stream"
        >
          <RefreshCw size={13} />
          Reconnect
        </button>
      </div>

      {deal.canManageWebhook && (
        <div className="border-b border-white/[0.08] bg-cyan-500/[0.05] px-4 py-2.5 text-xs">
          {!exists ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-zinc-300">
                Create a dedicated Discord webhook locked strictly to this transaction chat.
              </span>
              <button type="button" className="btn primary !min-h-8 !px-3 text-xs" disabled={creating} onClick={handleCreate}>
                {creating ? <Loader2 size={14} className="animate-spin" /> : <Webhook size={14} />}
                {creating ? 'Creating…' : 'Create Webhook'}
              </button>
            </div>
          ) : closed ? (
            <span className="text-amber-200/90">
              This transaction’s Discord webhook has been closed. Captured logs remain below.
            </span>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-200">
                  <Link2 size={13} />
                  <span>Dedicated Webhook Ready (Staff only)</span>
                  {channelId && <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">#{channelId}</span>}
                </div>
                {webhookUrl && (
                  <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-300">
                    {webhookUrl.slice(0, 44)}••••••••••••
                  </p>
                )}
              </div>
              {webhookUrl && (
                <button type="button" className="btn primary !min-h-8 !px-3 text-xs" onClick={copyUrl}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied URL' : 'Copy Webhook URL'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="error px-4 pt-2.5 text-xs">
          {error}
        </p>
      )}

      <div className="deal-log" ref={logRef} role="log" aria-label="Webhook messages">
        {messages.length === 0 ? (
          <div className="deal-no-messages text-center">
            <Webhook size={26} />
            <p className="text-sm font-medium text-zinc-200">
              {exists ? 'Waiting for webhook logs…' : 'No webhook created for this transaction yet'}
            </p>
            <p className="max-w-xs text-xs text-zinc-400">
              {exists
                ? 'Messages and embeds sent to this transaction’s dedicated Discord webhook appear here live in real time.'
                : 'Staff or Midman can click Create Webhook to link a private Discord webhook strictly to this chat.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((m) => {
              const stamp = m.createdAt ? fullStamp.format(new Date(m.createdAt)) : '';
              return (
                <article
                  key={m.id}
                  className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {m.avatarUrl ? (
                        <img
                          src={m.avatarUrl}
                          alt=""
                          className="size-6 shrink-0 rounded-full border border-white/10 object-cover"
                        />
                      ) : (
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-indigo-500/25 text-indigo-300">
                          <Webhook size={13} />
                        </span>
                      )}
                      <strong className="truncate text-xs font-semibold text-white">{m.author || 'Webhook'}</strong>
                      <span className="rounded bg-indigo-500/25 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-indigo-200">
                        APP
                      </span>
                    </div>
                    <time
                      dateTime={m.createdAt}
                      title={stamp}
                      className="shrink-0 text-[11px] font-medium text-cyan-300/90"
                    >
                      {formatSentAgo(m.createdAt, nowMs)}
                    </time>
                  </div>

                  {m.content && (
                    <div className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-zinc-100">
                      {renderDiscordText(m.content)}
                    </div>
                  )}

                  {Array.isArray(m.embeds) &&
                    m.embeds.map((emb, idx) => (
                      <DiscordEmbedCard
                        key={idx}
                        embed={emb}
                        onZoom={(url, title) => setZoomImg({ url, title })}
                      />
                    ))}

                  {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.attachments.map((att, idx) =>
                        att.contentType?.startsWith('image/') ? (
                          <button
                            key={idx}
                            type="button"
                            className="cursor-zoom-in"
                            onClick={() => setZoomImg({ url: att.url, title: att.name })}
                          >
                            <img
                              src={att.url}
                              alt={att.name}
                              className="max-h-48 rounded-lg border border-white/10 object-contain"
                            />
                          </button>
                        ) : (
                          <a
                            key={idx}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-cyan-300 hover:underline"
                          >
                            <ExternalLink size={12} />
                            {att.name}
                          </a>
                        ),
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {zoomImg && (
        <Dialog wide title={zoomImg.title || 'Webhook media'} close={() => setZoomImg(null)}>
          <div className="editor">
            <img
              src={zoomImg.url}
              alt={zoomImg.title || ''}
              className="mx-auto max-h-[75dvh] rounded-lg object-contain"
            />
          </div>
        </Dialog>
      )}
    </div>
  );
}
