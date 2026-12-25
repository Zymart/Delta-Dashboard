import { useState } from 'react';
import { Check, Copy, RefreshCw, Search } from 'lucide-react';
import Dialog from './Dialog.jsx';
import './admin-mobile.css';
export { request } from '../lib/api.js';

export const panel = 'relife-card min-w-0 rounded-xl';
export const card = panel + ' p-4 sm:p-5 space-y-4';
export const row = 'flex flex-wrap items-center gap-2';
export const toolbar = row + ' justify-between';
export const muted = 'text-xs muted';
export const field = 'field min-w-0';
export const heading = 'text-base font-semibold text-white';
export const primary = 'btn primary';
export const secondary = 'btn';
export const danger = 'btn plain error';
export const empty = 'w-full py-10 text-center text-sm text-[#acadb7]';

export function Status({ error, notice }) {
  if (!error && !notice) return null;
  return (
    <p
      role={error ? 'alert' : 'status'}
      className={error ? 'text-sm text-[#ff979b]' : 'text-sm text-emerald-300'}
    >
      {error || notice}
    </p>
  );
}

export function AdminTabs({ tabs, current, select, refresh, loading }) {
  return (
    <div className="admin-tabs flex items-start gap-2 border-b border-white/10">
      {tabs.length > 2 && (
        <select
          className="admin-section field"
          aria-label="Management section"
          value={current}
          onChange={(e) => select(e.target.value)}
        >
          {tabs.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      )}
      <div className="flex flex-1 flex-wrap gap-x-4 gap-y-1 sm:gap-x-6">
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => select(id)}
            aria-pressed={current === id}
            className={
              'flex min-h-11 cursor-pointer items-center gap-2 border-b-2 text-[13px] font-semibold transition ' +
              (current === id
                ? 'border-[#ff646a] text-white'
                : 'border-transparent text-[#acadb7] hover:text-white')
            }
          >
            <Icon size={16} className="hidden sm:block" />
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label="Refresh"
        title="Refresh"
        disabled={loading}
        onClick={refresh}
        className="grid size-10 cursor-pointer place-items-center rounded-lg text-[#acadb7] hover:bg-white/5 hover:text-white"
      >
        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
      </button>
    </div>
  );
}

export function SearchBox({ value, setValue, label, placeholder = label }) {
  return (
    <label className="search basis-44">
      <Search size={16} />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
    </label>
  );
}

export function Field({ label, children, ...props }) {
  return (
    <label className="block min-w-0 space-y-1.5 text-[13px] font-medium text-[#cbccd4]">
      <span className="block">{label}</span>
      {children || <input className={field} {...props} />}
    </label>
  );
}

export function Toggle({ label, detail, ...props }) {
  return (
    <label className={toolbar + ' min-h-11 cursor-pointer py-2'}>
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block text-sm font-semibold text-white">{label}</span>
        {detail && <span className={'block ' + muted}>{detail}</span>}
      </span>
      <input {...props} className="peer sr-only" type="checkbox" role="switch" />
      <span
        aria-hidden="true"
        className="relative h-6 w-11 rounded-full bg-white/20 transition after:absolute after:top-1 after:left-1 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[#ff646a] peer-checked:after:translate-x-5 peer-checked:after:bg-[#0c0d10] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-white"
      />
    </label>
  );
}

export function AdminDialog({ children, ...props }) {
  return (
    <Dialog {...props}>
      <div className="admin-panel space-y-4 p-4 text-sm [overflow-wrap:anywhere] sm:p-5">{children}</div>
    </Dialog>
  );
}

export function CopyButton({ text, label = 'Copy' }) {
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Copied');
    } catch {
      setStatus('Copy failed');
    }
    setTimeout(() => setStatus(''), 1800);
  }
  return (
    <button type="button" className={secondary} onClick={copy}>
      {status === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
      {status || label}
    </button>
  );
}
