import { useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Search, ShieldCheck, Star } from 'lucide-react';
import { request } from '../lib/api';
import Dialog from './Dialog';
import './transactions.css';

const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' });
const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  trailingZeroDisplay: 'stripIfInteger',
});

function MiniStars({ value, size = 13 }) {
  const rounded = Math.round(Number(value || 0));
  return (
    <span className="inline-flex items-center gap-0.5 text-amber-300" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} aria-hidden="true" fill={n <= rounded ? 'currentColor' : 'none'} />
      ))}
    </span>
  );
}

function MidmanReviewCard({ vouch }) {
  const hasCombined = Boolean(vouch.buyerReview || vouch.sellerReview);
  return (
    <article className="vouch-card relife-card space-y-3 border border-cyan-400/25 bg-gradient-to-b from-cyan-400/[0.06] to-transparent">
      <div className="bar items-start gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="grid size-10 shrink-0 place-items-center rounded-xl border border-cyan-300/35 bg-cyan-400/15 text-cyan-200"
            aria-hidden="true"
          >
            <ShieldCheck size={20} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-sm font-bold text-white">{vouch.recipient}</h2>
              <span className="rounded-md bg-cyan-400/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-200">
                Midman
              </span>
            </div>
            <p className="muted truncate text-xs">
              {vouch.recipientUsername ? `@${vouch.recipientUsername} · ` : ''}
              {vouch.product}
              {vouch.dealAmount != null && vouch.currency === 'PHP' ? ` · ${pesos.format(vouch.dealAmount)}` : ''}
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <MiniStars value={vouch.rating} size={14} />
          <div className="muted mt-0.5 text-[11px] font-semibold tabular-nums text-amber-200">
            {Number(vouch.rating || 0).toFixed(1)} / 5
          </div>
        </div>
      </div>

      {hasCombined ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            ['Buyer', vouch.buyerReview],
            ['Seller', vouch.sellerReview],
          ].map(([roleLabel, rev]) =>
            rev ? (
              <div
                key={roleLabel}
                className="relife-subcard space-y-1.5 rounded-xl border border-white/10 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-white">
                    <span className="muted font-normal">{roleLabel}: </span>
                    {rev.author}
                  </span>
                  <MiniStars value={rev.rating} size={11} />
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-zinc-300">
                  {rev.text || <span className="muted italic">Verified smooth transaction.</span>}
                </p>
              </div>
            ) : (
              <div
                key={roleLabel}
                className="relife-subcard flex items-center justify-center rounded-xl border border-dashed border-white/10 p-3 text-[11px] text-zinc-500"
              >
                {roleLabel} vouch pending
              </div>
            ),
          )}
        </div>
      ) : (
        vouch.text && <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">{vouch.text}</p>
      )}

      <div className="bar muted border-t border-white/10 pt-2 text-xs">
        <span>Verified by {vouch.author}</span>
        <time dateTime={vouch.createdAt}>{date.format(new Date(vouch.createdAt))}</time>
      </div>
    </article>
  );
}

export function Review({ vouch, showType = false }) {
  const [zoomProof, setZoomProof] = useState(false);

  if (vouch.type === 'midman') {
    return <MidmanReviewCard vouch={vouch} />;
  }

  return (
    <article className="vouch-card relife-card space-y-3">
      <div className="bar">
        <div className="flex min-w-0 items-center gap-3">
          <span className="avatar" aria-hidden="true">
            {vouch.recipient.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <h2 className="text-sm font-semibold">
              {vouch.recipient}
              {vouch.recipientUsername && (
                <span className="muted text-xs font-normal"> @{vouch.recipientUsername}</span>
              )}
            </h2>
            <p className="muted text-xs">
              {showType ? (vouch.type === 'buyer' ? 'Buyer' : 'Seller') : vouch.product}
            </p>
          </div>
        </div>
        <div className="vouch-stars" role="img" aria-label={vouch.rating + ' out of 5 stars'}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} size={15} aria-hidden="true" fill={n <= vouch.rating ? 'currentColor' : 'none'} />
          ))}
        </div>
      </div>
      {vouch.text && <p className="whitespace-pre-wrap text-sm leading-relaxed">{vouch.text}</p>}
      {vouch.proofImage && (
        <div>
          <button
            type="button"
            className="group relative block cursor-zoom-in overflow-hidden rounded-xl border border-white/10"
            onClick={() => setZoomProof(true)}
            aria-label="View transaction proof screenshot"
          >
            <img
              src={vouch.proofImage}
              alt="Transaction proof"
              loading="lazy"
              className="max-h-48 w-full object-cover transition group-hover:opacity-90"
            />
            <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-0.5 text-[10.5px] font-medium text-white">
              <ImageIcon size={11} /> Proof
            </span>
          </button>
          {zoomProof && (
            <Dialog title="Transaction proof" close={() => setZoomProof(false)} wide>
              <div className="editor">
                <img
                  src={vouch.proofImage}
                  alt="Transaction proof"
                  className="mx-auto max-h-[75dvh] rounded-xl object-contain"
                />
              </div>
            </Dialog>
          )}
        </div>
      )}
      <div className="bar muted text-xs">
        <span>By {vouch.author}</span>
        <time dateTime={vouch.createdAt}>{date.format(new Date(vouch.createdAt))}</time>
      </div>
    </article>
  );
}

export default function Vouches({ midman = false }) {
  const [reviews, setReviews] = useState(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const pending = useRef(null);

  const load = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const { vouches } = await request('deals?vouches=1', null, controller.signal);
      setReviews(vouches.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
      setError('');
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    }
  }, []);

  useEffect(() => {
    setQuery(new URLSearchParams(location.search).get('recipient') || '');
    load();
    window.addEventListener('focus', load);
    return () => {
      window.removeEventListener('focus', load);
      pending.current?.abort();
    };
  }, [load, midman]);

  const type = midman ? 'midman' : 'seller';
  const all = reviews?.filter((r) => r.type === type);
  const term = query.toLowerCase().trim();
  const visible = all?.filter((r) =>
    [
      r.author,
      r.recipient,
      '@' + (r.recipientUsername || ''),
      r.product,
      r.buyerReview?.author,
      r.sellerReview?.author,
      r.buyerReview?.text,
      r.sellerReview?.text,
    ]
      .join(' ')
      .toLowerCase()
      .includes(term),
  );
  const search = midman ? 'Search midman vouches' : 'Search seller vouches';

  return (
    <>
      <div className="bar">
        <h1 className="page-title">{midman ? 'Midman vouches' : 'Vouches'}</h1>
        {!!all?.length && (
          <label className="search">
            <Search size={17} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={search}
              placeholder={search}
            />
          </label>
        )}
      </div>
      {error && (
        <div className="notice error" role="alert">
          {error}
          <button onClick={load}>Try again</button>
        </div>
      )}
      {!reviews && !error && (
        <div className="empty" role="status">
          Loading vouches…
        </div>
      )}
      {visible &&
        (visible.length ? (
          <div className="vouch-grid">
            {visible.map((r) => (
              <Review key={r.id} vouch={r} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <Star size={28} />
            <p>{term ? 'No matching vouches' : midman ? 'No midman vouches yet' : 'No seller vouches yet'}</p>
            {term && (
              <button className="btn" onClick={() => setQuery('')}>
                Clear search
              </button>
            )}
          </div>
        ))}
    </>
  );
}
