import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function Dialog({ title, close, children, wide = false, busy = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={'modal text-left' + (wide ? ' wide' : '')}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close();
      }}
    >
      <div>
        <div className="bar modal-head">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close} disabled={busy}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
