import React from 'react';

export default function HowToUseView({ onNavigate }) {
  return (
    <div className="bg-[#F7F7F4] pt-14 pb-16 lg:pt-16 lg:pb-20">
      <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 space-y-10">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E4E0] pb-6">
          <div className="max-w-3xl">
            <div className="text-xs font-semibold uppercase tracking-widest text-slate-600">
              Quick Start Guide
            </div>
            <h1 className="mt-2 text-3xl lg:text-[2.5rem] font-bold tracking-tight text-slate-900">
              How to Use FogWatch
            </h1>
            <p className="mt-2.5 text-base lg:text-lg leading-relaxed text-slate-700">
              Everything you need to sleep through creeping winter fog delays or protect a tight
              two-leg train transfer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/app')}
              className="whitespace-nowrap rounded-xl bg-[#141E22] px-6 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-[#233137]"
            >
              Open App →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/demo')}
              className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-5 py-3 text-base font-semibold text-[#141E22] transition hover:bg-[#ECEEE9]"
            >
              Live Demo (Judges)
            </button>
          </div>
        </div>

        {/* 1. Choose Your Entry */}
        <section className="rounded-2xl border border-[#E2E4E0] bg-white p-7 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#141E22] font-mono text-sm font-bold text-white">
                  1
                </span>
                <h2 className="text-xl lg:text-2xl font-bold tracking-tight text-[#141E22]">
                  Choose Your Entry
                </h2>
              </div>
              <p className="mt-3 text-base leading-relaxed text-slate-700">
                Click <span className="font-semibold text-slate-900">Sign In / Sign Up</span> (to
                save and one-click autofill your frequent trips) or{' '}
                <span className="font-semibold text-slate-900">Continue as Guest</span> to open the
                live travel workspace (<code className="font-mono text-sm text-slate-900">/app</code>
                ) immediately.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/app')}
              className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-4 py-2.5 text-sm font-semibold text-[#141E22] transition hover:bg-[#ECEEE9]"
            >
              Launch /app Workspace →
            </button>
          </div>
        </section>

        {/* 2 & 3 Side-by-Side: Boarding Watch & Connection Watch */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* 2. Boarding Watch */}
          <section className="flex h-full flex-col rounded-2xl border border-[#E2E4E0] bg-white p-7 lg:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#141E22] font-mono text-sm font-bold text-white">
                  2
                </span>
                <h2 className="text-xl font-bold tracking-tight text-[#141E22]">
                  Boarding Watch (Sleep-Safe Wake-Up)
                </h2>
              </div>
              <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                Safe to Sleep → Leave Now
              </span>
            </div>

            <ul className="mt-5 space-y-4 text-base leading-relaxed text-slate-700">
              <li className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                Enter your <span className="font-semibold text-[#141E22]">train number/name</span>{' '}
                and <span className="font-semibold text-[#141E22]">boarding station</span>.
              </li>
              <li className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                Tap{' '}
                <span className="font-semibold text-[#141E22]">Allow Location (Live Traffic)</span>{' '}
                so FogWatch calculates your real-time road commute via Amazon Location Service and
                locks in your upstream{' '}
                <span className="font-semibold text-[#141E22]">Trigger Station</span>.
              </li>
              <li className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                Enable <span className="font-semibold text-[#141E22]">Looping Voice Alert</span> and
                tap <span className="font-semibold text-[#141E22]">Start Watching</span> before
                going to sleep. FogWatch keeps the screen awake, polls live train status, and sounds
                a repeating voice alarm as soon as the train reaches your Trigger Station—looping
                until you tap{' '}
                <span className="font-semibold text-[#141E22]">I&apos;m Awake — Dismiss Alarm</span>
                .
              </li>
            </ul>
          </section>

          {/* 3. Connection Watch */}
          <section className="flex h-full flex-col rounded-2xl border border-[#E2E4E0] bg-white p-7 lg:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#141E22] font-mono text-sm font-bold text-white">
                  3
                </span>
                <h2 className="text-xl font-bold tracking-tight text-[#141E22]">
                  Connection Watch (Missed-Transfer Protection)
                </h2>
              </div>
              <span className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                SAFE → AT RISK / MISSED
              </span>
            </div>

            <ul className="mt-5 space-y-4 text-base leading-relaxed text-slate-700">
              <li className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                Enter <span className="font-semibold text-[#141E22]">Train 1</span>, your{' '}
                <span className="font-semibold text-[#141E22]">Connection Station</span>, planned{' '}
                <span className="font-semibold text-[#141E22]">Train 2</span>,{' '}
                <span className="font-semibold text-[#141E22]">Final Destination</span>, and your
                preferred <span className="font-semibold text-[#141E22]">station buffer</span>.
              </li>
              <li className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                Toggle <span className="font-semibold text-[#141E22]">Voice Alert</span> and tap{' '}
                <span className="font-semibold text-[#141E22]">Start Watching</span>. FogWatch
                compares live arrival/departure times at the junction, flags{' '}
                <span className="font-semibold text-emerald-800">SAFE</span> vs{' '}
                <span className="font-semibold text-rose-800">AT RISK / MISSED</span>, and announces
                the <span className="font-semibold text-[#141E22]">next available train</span> to
                your destination if your connection is at risk.
              </li>
            </ul>
          </section>
        </div>

        {/* 4. Evaluating for a Hackathon? / Live Demo for Judges */}
        <section className="rounded-2xl border border-[#DCE2E7] bg-[#EEF2F5] p-7 lg:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#141E22] font-mono text-sm font-bold text-white">
                4
              </span>
              <h2 className="text-xl lg:text-2xl font-bold tracking-tight text-[#141E22]">
                Evaluating for a Hackathon? · Live Demo for Judges
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/demo')}
              className="whitespace-nowrap rounded-xl bg-[#141E22] px-6 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-[#233137]"
            >
              Open Live Demo (Judges) →
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-[#DCE2E7] bg-white p-5">
              <h3 className="text-base font-bold text-[#141E22]">Boarding Watch Demo</h3>
              <p className="mt-2 text-base leading-relaxed text-slate-700">
                Pick one of the 3 preset trains (origins are pinned near each station so traffic
                lead times work from anywhere), then click through{' '}
                <span className="font-semibold text-[#141E22]">Safe to Sleep</span>,{' '}
                <span className="font-semibold text-[#141E22]">Hit Trigger Station</span> (fires the
                looping voice alarm),{' '}
                <span className="font-semibold text-[#141E22]">Heavy Road Traffic</span> (shifts the
                trigger upstream), or{' '}
                <span className="font-semibold text-[#141E22]">Stale Feed</span>.
              </p>
            </div>

            <div className="rounded-xl border border-[#DCE2E7] bg-white p-5">
              <h3 className="text-base font-bold text-[#141E22]">Connection Watch Demo</h3>
              <p className="mt-2 text-base leading-relaxed text-slate-700">
                Test the{' '}
                <span className="font-semibold text-[#141E22]">18478 Kalinga Utkal Express</span> →{' '}
                <span className="font-semibold text-[#141E22]">18239 Shivnath Express</span>{' '}
                transfer at <span className="font-semibold text-[#141E22]">Bilaspur Jn (BSP)</span>{' '}
                toward <span className="font-semibold text-[#141E22]">Nagpur (NGP)</span> using the
                interactive <span className="font-semibold text-[#141E22]">Station Buffer</span>{' '}
                slider and the <span className="font-semibold text-emerald-800">Safe</span>,{' '}
                <span className="font-semibold text-amber-800">At Risk</span>, and{' '}
                <span className="font-semibold text-rose-800">Missed Connection</span> one-click
                scenarios.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
