import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, Star } from 'lucide-react';
import { request } from '../lib/api';
import './transactions.css';

const date = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' });

export function Review({ vouch, showType = false }) {
  return (
    <article className="vouch-card relife-card">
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
              {showType
                ? vouch.type === 'midman'
                  ? 'Midman'
                  : vouch.type === 'buyer'
                    ? 'Buyer'
                    : 'Seller'
                : vouch.product}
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
    [r.author, r.recipient, '@' + (r.recipientUsername || ''), r.product]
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
