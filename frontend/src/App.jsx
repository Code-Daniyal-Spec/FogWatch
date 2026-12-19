import React, { useEffect, useRef, useState } from 'react';
import AppWorkspace from './components/AppWorkspace';
import DemoView from './components/DemoView';
import HowToUseView from './components/HowToUseView';
import LandingView from './components/LandingView';
import Navbar from './components/Navbar';
import { stopLoopingAlarm } from './utils/alarm';
import {
  getSession,
  handleAuthCallback,
  isAuthConfigured,
  signOut,
  startSignIn,
} from './utils/auth';

function normalizePathname(pathname) {
  if (pathname === '/app') return '/app';
  if (pathname === '/demo') return '/demo';
  if (pathname === '/how-to-use') return '/how-to-use';
  return '/';
}

export default function App() {
  // Query parameters are only inspected by handleAuthCallback for OAuth PKCE (?code&state);
  // trip parameters, trigger stations, and alert states never read URL query strings.
  const [route, setRoute] = useState(() => normalizePathname(window.location.pathname));
  const [activeSection, setActiveSection] = useState('overview');
  const [user, setUser] = useState(() => getSession());
  const [authNotice, setAuthNotice] = useState('');
  const authCallbackRanRef = useRef(false);

  useEffect(() => {
    if (authCallbackRanRef.current) return;
    authCallbackRanRef.current = true;

    handleAuthCallback().then((result) => {
      if (result.user) {
        setUser(result.user);
      }
      if (result.handled && result.user && !result.error) {
        window.history.replaceState({}, document.title, '/app');
        setRoute('/app');
        setActiveSection('app');
      }
      if (result.error) {
        setAuthNotice(result.error);
      }
    });
  }, []);

  useEffect(() => {
    if (!authNotice) return undefined;
    const timer = setTimeout(() => setAuthNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [authNotice]);

  useEffect(() => {
    const onPopState = () => {
      stopLoopingAlarm();
      setRoute(normalizePathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (route === '/app') {
      setActiveSection('app');
      return undefined;
    }
    if (route === '/demo') {
      setActiveSection('demo');
      return undefined;
    }
    if (route === '/how-to-use') {
      setActiveSection('how-to-use');
      return undefined;
    }

    const updateFromScroll = () => {
      const archEl = document.getElementById('architecture');
      const howEl = document.getElementById('how-it-works');
      const offset = 160;

      if (archEl && archEl.getBoundingClientRect().top <= offset) {
        setActiveSection('architecture');
      } else if (howEl && howEl.getBoundingClientRect().top <= offset) {
        setActiveSection('how-it-works');
      } else {
        setActiveSection('overview');
      }
    };

    updateFromScroll();
    window.addEventListener('scroll', updateFromScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateFromScroll);
  }, [route]);

  const handleSignIn = async () => {
    if (!isAuthConfigured()) {
      setAuthNotice('Cognito auth not configured in this environment — continuing in Guest Demo mode');
      return;
    }
    try {
      const res = await startSignIn();
      if (!res?.ok && res?.message) {
        setAuthNotice(res.message);
      }
    } catch (err) {
      console.error('[FogWatch Auth] Sign-in launch failed:', err);
      setAuthNotice('Unable to launch Cognito Hosted UI — continuing in Guest Demo mode');
    }
  };

  const handleSignOut = () => {
    stopLoopingAlarm();
    setUser(null);
    signOut();
  };

  const handleNavigate = (targetPath, sectionId = null) => {
    stopLoopingAlarm();
    const normalized = normalizePathname(targetPath);
    if (window.location.pathname !== normalized) {
      window.history.pushState({}, '', normalized);
    }
    setRoute(normalized);

    if (sectionId) {
      setActiveSection(sectionId);
      requestAnimationFrame(() => {
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth' });
        }
      });
    } else {
      const fallbackSection =
        normalized === '/app'
          ? 'app'
          : normalized === '/demo'
            ? 'demo'
            : normalized === '/how-to-use'
              ? 'how-to-use'
              : 'overview';
      setActiveSection(fallbackSection);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F7F4] text-[#141E22]">
      <Navbar
        route={route}
        activeSection={activeSection}
        onNavigate={handleNavigate}
        user={user}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {authNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex max-w-md items-start gap-3 rounded-xl border border-[#E2E4E0] bg-white px-4 py-3 text-sm text-[#141E22] shadow-lg"
        >
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" />
          <p className="leading-snug text-[#141E22]">{authNotice}</p>
          <button
            type="button"
            onClick={() => setAuthNotice('')}
            aria-label="Dismiss notification"
            className="ml-1 shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold text-[#526066] hover:bg-[#F7F7F4] hover:text-[#141E22]"
          >
            Close
          </button>
        </div>
      )}

      <main>
        {route === '/app' ? (
          <AppWorkspace user={user} onSignIn={handleSignIn} onNavigate={handleNavigate} />
        ) : route === '/demo' ? (
          <DemoView onNavigate={handleNavigate} />
        ) : route === '/how-to-use' ? (
          <HowToUseView onNavigate={handleNavigate} />
        ) : (
          <LandingView
            onNavigate={handleNavigate}
            user={user}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
          />
        )}
      </main>

      <footer className="border-t border-[#E2E4E0] bg-[#F7F7F4]">
        <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-[#526066]">
          <span>
            FogWatch (Winter Hacks · AWS ap-southeast-2) — Live API fallback chain + Open-Meteo
            station weather.
          </span>
          <span className="font-mono text-xs">
            DynamoDB + deterministic Python engine
          </span>
        </div>
      </footer>
    </div>
  );
}
