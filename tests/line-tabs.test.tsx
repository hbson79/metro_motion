// @vitest-environment jsdom
import React from 'react';
import { it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import LineTabs from '../components/LineTabs';
afterEach(cleanup);

it('category tabs are stations on a line and keep pressed-button semantics', async () => {
  const onChange = vi.fn();
  const { container } = render(
    <LineTabs
      label="문서 카테고리"
      items={['전체', '교육', '안전']}
      value="교육"
      onChange={onChange}
    />,
  );
  const group = screen.getByLabelText('문서 카테고리');
  expect(group.classList.contains('category-tabs')).toBe(true);
  const buttons = screen.getAllByRole('button');
  expect(buttons.map((b) => b.textContent)).toEqual(['전체', '교육', '안전']);
  expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  expect(buttons[1].classList.contains('active')).toBe(true);
  expect(buttons[0].classList.contains('passed')).toBe(true);
  for (const el of container.querySelectorAll('.line-rail, .line-fill, .line-train'))
    expect(el.getAttribute('aria-hidden')).toBe('true');
  // Instant first placement, then later changes may animate.
  expect(group.dataset.ready).toBeUndefined();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  expect(group.dataset.ready).toBe('true');
  fireEvent.click(buttons[2]);
  expect(onChange).toHaveBeenCalledWith('안전');
});
