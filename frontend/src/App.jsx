import React, { useEffect, useState } from 'react';
import DemoView from './components/DemoView';
import HowToUseView from './components/HowToUseView';
import LandingView from './components/LandingView';
import Navbar from './components/Navbar';

function normalizePathname(pathname) {
  if (pathname === '/demo') return '/demo';
  if (pathname === '/how-to-use') return '/how-to-use';
  return '/';
}

export default function App() {
  // Intentionally ignore window.location.search (query parameters are never trusted for trip state).
  const [route, setRoute] = useState(() => normalizePathname(window.location.pathname));
  const [activeSection, setActiveSection] = useState('overview');

  useEffect(() => {
    const onPopState = () => {
      setRoute(normalizePathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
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

  const handleNavigate = (targetPath, sectionId = null) => {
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
        normalized === '/demo'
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
      <Navbar route={route} activeSection={activeSection} onNavigate={handleNavigate} />

      <main>
        {route === '/demo' ? (
          <DemoView />
        ) : route === '/how-to-use' ? (
          <HowToUseView onNavigate={handleNavigate} />
        ) : (
          <LandingView onNavigate={handleNavigate} />
        )}
      </main>

      <footer className="border-t border-[#E2E4E0] bg-[#F7F7F4]">
        <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 flex flex-wrap items-center justify-between gap-3 py-6 text-sm text-[#526066]">
          <span>
            FogWatch (Winter Hacks · AWS ap-southeast-2) — Train positions &amp; delays are
            SIMULATED; station weather is LIVE via Open-Meteo.
          </span>
          <span className="font-mono text-xs">
            DynamoDB + deterministic Python engine
          </span>
        </div>
      </footer>
    </div>
  );
}
