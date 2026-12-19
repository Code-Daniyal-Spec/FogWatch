import React from 'react';

export default function Navbar({
  route,
  onNavigate,
  user,
  onSignIn,
  onSignOut,
}) {
  const isApp = route === '/app';
  const isDemo = route === '/demo';
  const isHowToUse = route === '/how-to-use';

  const navLinkClass = (active) =>
    active
      ? 'whitespace-nowrap rounded-lg bg-[#E9EBE6] px-3.5 py-2 text-base font-semibold text-slate-900 transition'
      : 'whitespace-nowrap rounded-lg px-3.5 py-2 text-base font-medium text-slate-700 transition hover:bg-[#ECEEE9]/70 hover:text-slate-900';

  const displayName = user
    ? user.name || (user.email ? user.email.split('@')[0] : 'Account')
    : '';

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E4E0] bg-[#F7F7F4]/95 backdrop-blur">
      <div className="mx-auto flex min-h-[76px] w-full max-w-7xl items-center justify-between gap-6 px-6 py-4">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="flex items-center gap-3 text-slate-900 focus:outline-none"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E4E0] bg-white shadow-sm">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              className="h-5 w-5 text-slate-900"
              aria-hidden="true"
            >
              <path d="M4 12h16" strokeLinecap="round" />
              <circle cx="8" cy="12" r="2.2" fill="currentColor" />
              <circle cx="17" cy="12" r="2.2" />
              <path d="M5 17h14M7 7h10" strokeLinecap="round" opacity="0.45" />
            </svg>
          </span>
          <span className="text-xl font-bold tracking-tight text-slate-900">FogWatch</span>
          <span className="hidden rounded-md border border-[#E2E4E0] bg-white px-2.5 py-0.5 font-mono text-xs font-medium text-slate-600 sm:inline-block">
            ap-southeast-2
          </span>
        </a>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Primary Navigation">
          <a
            href="/app"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/app');
            }}
            className={navLinkClass(isApp)}
          >
            App
          </a>
          <a
            href="/demo"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/demo');
            }}
            className={navLinkClass(isDemo)}
          >
            Live Demo (Judges)
          </a>
          <a
            href="/how-to-use"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/how-to-use');
            }}
            className={navLinkClass(isHowToUse)}
          >
            How to Use
          </a>
        </nav>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <span
                className="hidden max-w-[160px] truncate rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 font-mono text-xs font-semibold text-emerald-900 lg:inline-block"
                title={user.email || displayName}
              >
                {displayName}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                title={`Sign Out (${displayName})`}
                className="max-w-[220px] truncate whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-4 py-2.5 text-[15px] font-semibold text-slate-900 transition hover:bg-[#ECEEE9]"
              >
                Sign Out ({displayName})
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-4 py-2.5 text-[15px] font-semibold text-slate-900 transition hover:bg-[#ECEEE9]"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('/app')}
            className="whitespace-nowrap rounded-xl bg-[#141E22] px-5 py-2.5 text-[15px] font-semibold text-white shadow-sm transition hover:bg-[#233137]"
          >
            Open App
          </button>
        </div>
      </div>
    </header>
  );
}
