import { useEffect, useRef } from 'react';
import { haptic } from '../lib/haptics.js';

const CLOSE_AT = 80;

export function Toggle({ id, label, hint, checked, onChange, disabled }) {
  return (
    <label className="row toggle-row" htmlFor={id}>
      <span className="row-text">
        <span className="row-label">{label}</span>
        <span className="row-hint">{hint}</span>
      </span>
      <input
        id={id}
        type="checkbox"
        switch=""
        role="switch"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          haptic('tick');
          onChange(e.target.checked);
        }}
      />
    </label>
  );
}

export default function Sheet({ open, onClose, className = 'sheet', titleId, title, closeLabel, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  // Drag a sheet down by its head to close it. Taps on the head's own buttons are left alone.
  const drag = useRef(null);
  const move = (dy, animate) => {
    const el = ref.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 200ms var(--ease-out)' : 'none';
    el.style.transform = dy ? `translateY(${dy}px)` : '';
  };
  const end = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    const dy = e.clientY - d.y;
    if (e.type === 'pointerup' && dy > CLOSE_AT) {
      move(0, false);
      onClose();
    } else move(0, true);
  };
  const swipe = {
    onPointerDown: (e) => {
      drag.current = { y: e.clientY, moved: false };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d) return;
      const dy = e.clientY - d.y;
      if (!d.moved && dy > 6) {
        d.moved = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      if (d.moved) move(Math.max(0, dy), false);
    },
    onPointerUp: end,
    onPointerCancel: end,
  };

  return (
    <dialog ref={ref} className={className} aria-labelledby={titleId} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      {open && <div className="sheet-body">
        <div className="sheet-head" {...swipe}>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="text-btn" onClick={onClose}>
            {closeLabel}
          </button>
        </div>
        {children}
      </div>}
    </dialog>
  );
}
