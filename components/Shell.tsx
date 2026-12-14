'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { CSSProperties } from 'react';
import { Clapperboard, Files, ShieldCheck, Presentation } from 'lucide-react';
import ThemeToggle from './ThemeToggle';

// Each menu is a station on the METRO MOTION line; the admin studio is the terminal.
const stations = [
  { href: '/', label: '교육 영상', short: '교육 영상', english: 'VIDEOS', icon: Clapperboard },
  {
    href: '/documents',
    label: '자료 라이브러리',
    short: '자료',
    english: 'RESOURCES',
    icon: Files,
  },
  {
    href: '/slides',
    label: 'HTML 슬라이드',
    short: '슬라이드',
    english: 'SLIDES',
    icon: Presentation,
  },
  { href: '/admin', label: '관리자 스튜디오', short: '관리자', english: '종착', icon: ShieldCheck },
];
const code = (i: number) => `MM ${String(i + 1).padStart(2, '0')}`;
const isAt = (path: string, href: string) =>
  path === href || (href !== '/' && path.startsWith(`${href}/`));

function stationFor(path: string) {
  const index = stations.findIndex((s) => isAt(path, s.href));
  if (index >= 0) return { index, code: code(index), name: stations[index].label };
  return { index: -1, code: 'MM', name: path.startsWith('/request') ? '영상 제작 요청' : '안내' };
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const isFeed = path === '/';
  const here = stationFor(path);
  const line = { '--station': here.index } as CSSProperties;
  const offRoute = here.index < 0 ? 'off-route' : '';
  return (
    <>
      <a href="#main" className="skip-link">
        본문으로 건너뛰기
      </a>
      <aside className="sidebar">
        <Link href="/" className="wordmark" aria-label="METRO MOTION 홈">
          <span className="roundel" aria-hidden="true" />
          <span>
            <b>METRO MOTION</b>
            <small>승무원 교육 영상</small>
          </span>
        </Link>
        <div className="side-label">노선도</div>
        <nav aria-label="주 메뉴">
          <div className={`route ${offRoute}`} style={line}>
            <span className="route-fill" aria-hidden="true" />
            <span className="route-train" aria-hidden="true" />
            <ol>
              {stations.map(({ href, label, english, icon: Icon }, i) => (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={i === here.index ? 'page' : undefined}
                    className={`station ${i === 3 ? 'admin-link terminal' : 'nav-link'} ${
                      i === here.index ? 'selected' : i < here.index ? 'passed' : ''
                    }`}
                  >
                    <span className="station-dot" aria-hidden="true" />
                    <span className="station-text">
                      <span className="station-name">{label}</span>
                      <small className="station-meta">
                        {code(i)} · {english}
                      </small>
                    </span>
                    <Icon className="station-icon" size={17} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </nav>
        <div className="sidebar-bottom">
          <div className="editorial-note">
            <p>안전 운행의 첫걸음</p>
            <span>짧은 영상으로 절차를 먼저 익히세요.</span>
          </div>
          <ThemeToggle />
          <div className="side-footer">
            METRO MOTION <span>CREW TRAINING</span>
          </div>
        </div>
      </aside>
      <div className="app-body">
        {!isFeed && (
          <header className="topbar">
            <span className="topbar-title">
              <span className="station-badge">{here.code}</span>
              <span className="topbar-label">이번 역</span>
              <strong>{here.name}</strong>
            </span>
            <ThemeToggle className="compact" />
          </header>
        )}
        <main id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <nav className={`mobile-nav ${offRoute}`} aria-label="모바일 메뉴" style={line}>
        <span className="mobile-rail" aria-hidden="true" />
        <span className="mobile-train" aria-hidden="true" />
        {stations.map(({ href, short, icon: Icon }, i) => (
          <Link key={href} href={href} aria-current={i === here.index ? 'page' : undefined}>
            <span className="station-dot" aria-hidden="true" />
            <Icon size={18} aria-hidden="true" />
            <span>{short}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
