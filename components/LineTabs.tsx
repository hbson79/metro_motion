'use client';
import { useLayoutEffect, useRef } from 'react';

type Props = {
  label: string;
  items: string[];
  value: string;
  onChange: (value: string) => void;
};

/** Category tabs drawn as stations on a line; the train slides to the selected stop. */
export default function LineTabs({ label, items, value, onChange }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const active = Math.max(0, items.indexOf(value));
  useLayoutEffect(() => {
    const node = wrap.current;
    if (!node) return;
    const place = () => {
      const buttons = node.querySelectorAll<HTMLButtonElement>('button');
      if (!buttons.length) return;
      const center = (b: HTMLButtonElement) => b.offsetLeft + b.offsetWidth / 2;
      node.style.setProperty('--line-start', `${center(buttons[0])}px`);
      node.style.setProperty('--line-end', `${center(buttons[buttons.length - 1])}px`);
      node.style.setProperty(
        '--line-at',
        `${center(buttons[Math.min(active, buttons.length - 1)])}px`,
      );
      // First placement is instant; only later category changes animate the train.
      // Flush styles so the first position is committed before transitions turn on.
      if (!node.dataset.ready) {
        void node.offsetWidth;
        requestAnimationFrame(() => (node.dataset.ready = 'true'));
      }
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(place);
    observer.observe(node);
    return () => observer.disconnect();
  }, [active, items]);
  return (
    <div ref={wrap} className="category-tabs line-tabs" aria-label={label}>
      <span className="line-rail" aria-hidden="true" />
      <span className="line-fill" aria-hidden="true" />
      <span className="line-train" aria-hidden="true" />
      {items.map((c, i) => (
        <button
          key={c}
          type="button"
          aria-pressed={c === value}
          className={c === value ? 'active' : i < active ? 'passed' : ''}
          onClick={() => onChange(c)}
        >
          <span className="line-dot" aria-hidden="true" />
          {c}
        </button>
      ))}
    </div>
  );
}
