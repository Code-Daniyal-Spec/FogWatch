import React from 'react';

export default function Navbar({
  route,
  activeSection,
  onNavigate,
  user,
  onSignIn,
  onSignOut,
}) {
  const isDemo = route === '/demo';
  const isHowToUse = route === '/how-to-use';
  const isHowItWorks = route === '/' && activeSection === 'how-it-works';
  const isArchitecture = route === '/' && activeSection === 'architecture';

  const navLinkClass = (active) =>
    active
      ? 'whitespace-nowrap rounded-md bg-[#E9EBE6] px-3 py-1.5 text-base lg:text-[17px] font-semibold text-[#141E22] transition'
      : 'whitespace-nowrap rounded-md px-3 py-1.5 text-base lg:text-[17px] font-medium text-[#526066] transition hover:text-[#141E22]';

  const displayName = user
    ? user.name || (user.email ? user.email.split('@')[0] : 'Account')
    : '';

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E4E0] bg-[#F7F7F4]/95 backdrop-blur">
      <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 flex items-center justify-between gap-4 py-3.5">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="flex items-center gap-2.5 text-[#141E22] focus:outline-none"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E4E0] bg-white shadow-sm">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-4 w-4 text-[#141E22]"
              aria-hidden="true"
            >
              <path d="M4 12h16" strokeLinecap="round" />
              <circle cx="8" cy="12" r="2.2" fill="currentColor" />
              <circle cx="17" cy="12" r="2.2" />
              <path d="M5 17h14M7 7h10" strokeLinecap="round" opacity="0.45" />
            </svg>
          </span>
          <span className="text-lg font-bold tracking-tight">FogWatch</span>
          <span className="hidden rounded border border-[#E2E4E0] bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-[#526066] sm:inline-block">
            ap-southeast-2
          </span>
        </a>

        <nav className="hidden items-center gap-2 md:flex" aria-label="Primary Navigation">
          <a
            href="/demo"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/demo');
            }}
            className={navLinkClass(isDemo)}
          >
            Live Demo
          </a>
          <a
            href="/#how-it-works"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/', 'how-it-works');
            }}
            className={navLinkClass(isHowItWorks)}
          >
            How it Works
          </a>
          <a
            href="/#architecture"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/', 'architecture');
            }}
            className={navLinkClass(isArchitecture)}
          >
            Architecture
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

        <div className="flex items-center gap-2.5">
          {user ? (
            <>
              <span
                className="hidden max-w-[160px] truncate rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-emerald-900 sm:inline-block"
                title={user.email || displayName}
              >
                {displayName}
              </span>
              <button
                type="button"
                onClick={onSignOut}
                title={`Sign Out (${displayName})`}
                className="max-w-[200px] truncate whitespace-nowrap rounded-lg border border-[#E2E4E0] bg-white px-3.5 py-2 text-sm font-semibold text-[#141E22] transition hover:bg-[#ECEEE9]"
              >
                Sign Out ({displayName})
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="whitespace-nowrap rounded-lg border border-[#E2E4E0] bg-white px-3.5 py-2 text-sm font-semibold text-[#141E22] transition hover:bg-[#ECEEE9]"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('/demo')}
            className="whitespace-nowrap rounded-lg bg-[#141E22] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#233137]"
          >
            Open Live Demo
          </button>
        </div>
      </div>
    </header>
  );
}
