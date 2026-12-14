// @vitest-environment jsdom
import React from 'react';
import { it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
import Shell from '../components/Shell';

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const view = (path: string) => {
  pathname = path;
  return render(
    <Shell>
      <p>본문</p>
    </Shell>,
  );
};

it('renders the sidebar as a route map whose train stops at the current station', () => {
  const { container } = view('/documents');
  const menu = screen.getByRole('navigation', { name: '주 메뉴' });
  const stations = within(menu).getAllByRole('link');
  expect(stations.map((a) => a.getAttribute('href'))).toEqual([
    '/',
    '/documents',
    '/slides',
    '/admin',
  ]);
  expect(
    within(menu)
      .getByRole('link', { name: /자료 라이브러리/ })
      .getAttribute('aria-current'),
  ).toBe('page');
  expect(within(menu).getByText('MM 04 · 종착')).toBeTruthy();
  const route = container.querySelector('.route') as HTMLElement;
  expect(route.style.getPropertyValue('--station')).toBe('1');
  expect(route.querySelector('.route-train')?.getAttribute('aria-hidden')).toBe('true');
  expect(container.querySelectorAll('.sidebar .nav-link')).toHaveLength(3);
});

it('shows the current station in the topbar with theme controls, but not on the feed', () => {
  view('/slides/abc');
  const topbar = document.querySelector('.topbar') as HTMLElement;
  expect(within(topbar).getByText('MM 03')).toBeTruthy();
  expect(within(topbar).getByText('HTML 슬라이드')).toBeTruthy();
  expect(within(topbar).getByRole('group', { name: '화면 모드' })).toBeTruthy();
  cleanup();
  view('/');
  expect(document.querySelector('.topbar')).toBeNull();
  expect(screen.getAllByRole('group', { name: '화면 모드' })).toHaveLength(1);
});

it('moves the mobile line train with the route and hides it off-route', () => {
  const { container } = view('/admin');
  const mobile = screen.getByRole('navigation', { name: '모바일 메뉴' });
  expect(within(mobile).getAllByRole('link')).toHaveLength(4);
  expect(within(mobile).getByRole('link', { name: '관리자' }).getAttribute('aria-current')).toBe(
    'page',
  );
  expect(
    (container.querySelector('.mobile-nav') as HTMLElement).style.getPropertyValue('--station'),
  ).toBe('3');
  cleanup();
  const other = view('/request');
  expect(other.container.querySelector('.route')?.classList.contains('off-route')).toBe(true);
  expect(
    within(document.querySelector('.topbar') as HTMLElement).getByText('영상 제작 요청'),
  ).toBeTruthy();
});
