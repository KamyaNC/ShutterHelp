import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LOOKS } from '../lib/grade.js';

const ITEMS = [{ id: 'auto', name: 'Auto' }, ...LOOKS];

function LookStrip({ value, autoLook, onChange }) {
  const scroller = useRef(null);
  const track = useRef(null);
  const [lens, setLens] = useState(null);
  const [moving, setMoving] = useState(false);
  const fromScroll = useRef(false);
  const ignoreUntil = useRef(0);
  const current = useRef(value);
  current.current = value;

  // The strip is first laid out while the camera screen is still hidden, and measures nothing
  // then: measure again whenever the chosen item gets or changes its size.
  useEffect(() => {
    const el = track.current?.querySelector(`[data-look="${value}"]`);
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => {
      if (!el.offsetWidth) return;
      setLens({ x: el.offsetLeft, w: el.offsetWidth });
      ignoreUntil.current = performance.now() + 500;
      el.scrollIntoView({ block: 'nearest', inline: 'center' });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [value]);

  useLayoutEffect(() => {
    const el = track.current?.querySelector(`[data-look="${value}"]`);
    if (!el) return undefined;
    setLens({ x: el.offsetLeft, w: el.offsetWidth });
    if (!fromScroll.current) {
      ignoreUntil.current = performance.now() + 500;
      el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
    fromScroll.current = false;
    setMoving(true);
    const t = setTimeout(() => setMoving(false), 260);
    return () => clearTimeout(t);
  }, [value]);

  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return undefined;
    let raf = 0;
    const onScroll = () => {
      if (performance.now() < ignoreUntil.current) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const box = sc.getBoundingClientRect();
        const mid = box.left + box.width / 2;
        let best = null;
        let bestD = Infinity;
        for (const el of track.current.querySelectorAll('[data-look]')) {
          const r = el.getBoundingClientRect();
          const c = r.left + r.width / 2;
          const d = Math.abs(c - mid);
          if (d < bestD) {
            bestD = d;
            best = el.dataset.look;
          }
        }
        if (best && best !== current.current) {
          fromScroll.current = true;
          onChange(best);
        }
      });
    };
    sc.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      sc.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [onChange]);

  const autoName = LOOKS.find((l) => l.id === autoLook)?.name;

  return (
    <div className="looks" ref={scroller} role="radiogroup" aria-label="Look">
      <div className="looks-track" ref={track}>
        {lens && (
          <span
            className={`lens ${moving ? 'lens-moving' : ''}`}
            aria-hidden="true"
            style={{ transform: `translateX(${lens.x}px)`, width: `${lens.w}px` }}
          />
        )}
        {ITEMS.map((l) => (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={value === l.id}
            aria-label={l.id === 'auto' && autoName ? `Auto, ${autoName}` : l.name}
            data-look={l.id}
            className={`look ${value === l.id ? 'on' : ''}`}
            onClick={() => onChange(l.id)}
          >
            <span className={`swatch swatch-${l.id}`} aria-hidden="true" />
            {l.name}
            {l.id === 'auto' && value === 'auto' && autoName && <span className="look-auto">{autoName}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export default memo(LookStrip);
