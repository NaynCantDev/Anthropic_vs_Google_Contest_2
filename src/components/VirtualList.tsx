import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';

export interface VirtualListHandle {
  /** Scrolls so that `position` is visible. 'nearest' does nothing if it already is. */
  scrollToPosition(position: number, align?: 'nearest' | 'center'): void;
}

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  count: number;
  rowHeight: number;
  renderRow: (position: number) => ReactNode;
  overscan?: number;
}

/** Fallback viewport height for environments without layout (e.g. jsdom). */
const FALLBACK_HEIGHT = 640;

/**
 * Minimal fixed-height windowed list: only rows intersecting the viewport (plus
 * an overscan margin) are mounted, so 5,000+ rows stay cheap to render.
 */
export const VirtualList = forwardRef<VirtualListHandle, Props>(function VirtualList(
  { count, rowHeight, renderRow, overscan = 8, style, ...rest },
  ref,
) {
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(FALLBACK_HEIGHT);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight || FALLBACK_HEIGHT);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep scrollTop valid when the list shrinks (e.g. after filtering).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const max = Math.max(0, count * rowHeight - el.clientHeight);
    if (el.scrollTop > max) {
      el.scrollTop = max;
      setScrollTop(max);
    }
  }, [count, rowHeight]);

  const scrollToPosition = useCallback(
    (position: number, align: 'nearest' | 'center' = 'nearest') => {
      const el = scroller.current;
      if (!el || position < 0 || position >= count) return;
      const viewport = el.clientHeight || height;
      const top = position * rowHeight;
      let next = el.scrollTop;
      if (align === 'center') next = top - viewport / 2 + rowHeight / 2;
      else if (top < el.scrollTop) next = top;
      else if (top + rowHeight > el.scrollTop + viewport) next = top + rowHeight - viewport;
      next = Math.max(0, Math.min(next, count * rowHeight - viewport));
      if (Math.abs(next - el.scrollTop) > 0.5) {
        el.scrollTop = next;
        setScrollTop(next);
      }
    },
    [count, rowHeight, height],
  );

  useImperativeHandle(ref, () => ({ scrollToPosition }), [scrollToPosition]);

  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const last = Math.min(count, Math.ceil((scrollTop + height) / rowHeight) + overscan);
  const rows: ReactNode[] = [];
  for (let p = first; p < last; p++) rows.push(renderRow(p));

  return (
    <div
      ref={scroller}
      style={{ ...style, overflowY: 'auto', position: 'relative' }}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      {...rest}
    >
      <div style={{ height: count * rowHeight, position: 'relative' }}>
        <div style={{ position: 'absolute', top: first * rowHeight, left: 0, right: 0 }}>{rows}</div>
      </div>
    </div>
  );
});
