import React from 'react';

const FOG_STATS = [
  {
    stat: '>77% Punctuality',
    description:
      'Overall Indian Railways punctuality in 2025–26 across ~25,000 daily trains, leaving major winter corridor disruptions.',
    source: 'PIB / Ministry of Railways, Mar 2026',
  },
  {
    stat: '12.1% vs 4.4%',
    description:
      'Scheduled Mail/Express trains losing punctuality to fog on Northern Railway vs. North Western Railway.',
    source: 'Lok Sabha SQ 165, Feb 2026',
  },
  {
    stat: '75 → 30 kmph',
    description:
      'Mandatory fog speed caps on Green vs. Double Yellow automatic signals—the math behind 15–30 min creeping delays.',
    source: 'Railway Board Fog Rules, Oct 2025',
  },
  {
    stat: '33,624 Units',
    description:
      'GPS-based Fog Safe Devices deployed nationwide to warn loco pilots ahead of signals in low visibility.',
    source: 'Lok Sabha UQ 3916, Aug 2026',
  },
  {
    stat: '20% Reduction',
    description:
      'Peak fog-window (Dec 20 – Jan 31) directive cutting yard and shunting movements to keep core corridors moving.',
    source: 'Railway Board Fog Rules, Oct 2025',
  },
  {
    stat: '~56 Suspensions',
    description:
      'Seasonal train cancellations on a single Northern Railway winter corridor to avoid chronic multi-hour delays.',
    source: 'Northern Railway Winter Advisory',
  },
];

const AWS_COMPONENTS = [
  {
    name: 'API Gateway',
    detail: 'HTTP API + strict payload validation for /trips, /trips/{tripId}, and /tick routes.',
  },
  {
    name: 'AWS Lambda',
    detail: 'Python 3.12 runtime executing pure deterministic engine.py evaluation logic.',
  },
  {
    name: 'Amazon DynamoDB',
    detail: 'fogwatch-trips table keyed by opaque UUIDv4 tripId with automatic 24h TTL cleanup.',
  },
  {
    name: 'EventBridge Scheduler',
    detail: '5-minute periodic checks sweeping active watches without client polling.',
  },
  {
    name: 'Amazon SNS',
    detail: 'Deduplicated email alert delivery triggered once per transition into LEAVE_NOW or AT_RISK.',
  },
  {
    name: 'CloudWatch',
    detail: 'Structured Lambda logs and invocation traces across ap-southeast-2.',
  },
];

const HONESTY_ITEMS = [
  {
    title: 'Not a live Indian Railways / NTES tracker.',
    body: 'Train positions, fog delays, and fallback schedules are explicitly labelled SIMULATED; only station weather and visibility are fetched LIVE from Open-Meteo.',
  },
  {
    title: 'Not a live road-traffic navigation app yet.',
    body: 'Commute travel times currently use a configurable slider (15–120 min) to model campus vs. metro traffic.',
  },
  {
    title: 'Not a guarantee you will catch your train.',
    body: 'Uses scheduled rail offsets and deterministic buffers as a conservative decision aid—not accounting for sudden diversions or unannounced halts.',
  },
  {
    title: 'Not a booking, refund, or PNR platform.',
    body: 'Surfaces viable fallback trains when a connection is at risk, without integrating with IRCTC ticketing.',
  },
  {
    title: 'Not an account or personal-data platform.',
    body: 'No login required in this MVP; trips use anonymous UUIDv4 records with automatic 24-hour TTL cleanup.',
  },
  {
    title: 'Not an automated alert spammer.',
    body: (
      <>
        Sends deduplicated SNS alerts only once per threshold crossing into{' '}
        <span className="font-semibold text-[#141E22]">Leave Now</span> or{' '}
        <span className="font-semibold text-[#141E22]">Connection at Risk</span>, never nagging on
        minor ETA ticks.
      </>
    ),
  },
];

export default function LandingView({ onNavigate, user, onSignIn, onSignOut }) {
  const displayName = user
    ? user.name || (user.email ? user.email.split('@')[0] : 'Account')
    : '';

  return (
    <div>
      {/* Band 1 — Hero (#F7F7F4) */}
      <section className="bg-[#F7F7F4] py-16 lg:py-24">
        <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
          <div className="space-y-7 lg:col-span-7">
            <h1 className="text-5xl lg:text-6xl xl:text-[4.25rem] font-bold leading-[1.06] tracking-tight text-[#141E22]">
              Sleep through the fog creep. Leave on the checkpoint.
            </h1>

            <p className="max-w-2xl text-lg lg:text-xl leading-relaxed text-[#526066]">
              FogWatch replaces noisy, creeping railway ETAs with physical upstream station
              checkpoints, dynamic road lead times, and honest staleness checks—built on AWS.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              {user ? (
                <button
                  type="button"
                  onClick={() => onNavigate('/app')}
                  className="whitespace-nowrap rounded-xl bg-[#141E22] px-6 py-3.5 text-base font-semibold text-white shadow-sm transition hover:bg-[#233137]"
                >
                  Open Travel App →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="whitespace-nowrap rounded-xl bg-[#141E22] px-6 py-3.5 text-base font-semibold text-white shadow-sm transition hover:bg-[#233137]"
                >
                  Sign In / Sign Up
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigate('/app')}
                className="whitespace-nowrap rounded-xl border border-[#141E22] bg-white px-6 py-3.5 text-base font-semibold text-[#141E22] transition hover:bg-[#ECEEE9]"
              >
                {user ? `Signed in as ${displayName}` : 'Continue as Guest'}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/demo')}
                className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-6 py-3.5 text-base font-semibold text-[#526066] transition hover:bg-[#ECEEE9] hover:text-[#141E22]"
              >
                Live Demo (Judges)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm text-[#526066]">
              <a
                href="#how-it-works"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/', 'how-it-works');
                }}
                className="font-medium text-[#526066] underline underline-offset-4 hover:text-[#141E22]"
              >
                See how checkpoint logic works ↓
              </a>
              {user && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="max-w-[240px] truncate font-medium text-emerald-900 underline underline-offset-4 hover:text-[#141E22]"
                >
                  Sign Out ({displayName})
                </button>
              )}
            </div>
          </div>

          {/* Minimalist 3-Node Checkpoint Visual */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-[#E2E4E0] bg-white p-7 lg:p-8 shadow-sm">
              <div className="mb-6 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Physical Checkpoint Model
                </span>
                <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800">
                  Safe to Sleep
                </span>
              </div>

              <svg
                viewBox="0 0 480 164"
                className="w-full"
                role="img"
                aria-label="Three-node checkpoint flow: Train Upstream to Trigger Station to Boarding Station"
              >
                {/* Connecting track */}
                <line
                  x1="68"
                  y1="58"
                  x2="240"
                  y2="58"
                  stroke="#CBD5D1"
                  strokeWidth="3.5"
                  strokeDasharray="6 6"
                />
                <line x1="240" y1="58" x2="412" y2="58" stroke="#141E22" strokeWidth="3.5" />

                {/* Directional arrows */}
                <path
                  d="M148 51 L159 58 L148 65"
                  fill="none"
                  stroke="#526066"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M320 51 L331 58 L320 65"
                  fill="none"
                  stroke="#141E22"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Node 1: Train Upstream */}
                <circle cx="68" cy="58" r="20" fill="#F7F7F4" stroke="#526066" strokeWidth="2.5" />
                <circle cx="68" cy="58" r="7" fill="#526066" />
                <text x="68" y="106" textAnchor="middle" fill="#141E22" fontSize="14.5" fontWeight="600">
                  Train Upstream
                </text>
                <text x="68" y="128" textAnchor="middle" fill="#526066" fontSize="12">
                  ETAs ignored
                </text>

                {/* Node 2: Trigger Station */}
                <circle cx="240" cy="58" r="22" fill="#FEF3C7" stroke="#B45309" strokeWidth="2.5" />
                <circle cx="240" cy="58" r="8" fill="#B45309" />
                <text x="240" y="106" textAnchor="middle" fill="#141E22" fontSize="14.5" fontWeight="700">
                  Trigger Station
                </text>
                <text x="240" y="128" textAnchor="middle" fill="#92400E" fontSize="12">
                  Wake-up gate
                </text>

                {/* Node 3: Boarding Station */}
                <circle cx="412" cy="58" r="20" fill="#141E22" stroke="#141E22" strokeWidth="2.5" />
                <circle cx="412" cy="58" r="7" fill="#FFFFFF" />
                <text x="412" y="106" textAnchor="middle" fill="#141E22" fontSize="14.5" fontWeight="600">
                  Boarding Station
                </text>
                <text x="412" y="128" textAnchor="middle" fill="#526066" fontSize="12">
                  Road + buffer lead
                </text>
              </svg>

              <p className="mt-5 border-t border-[#E2E4E0] pt-4 text-base text-[#526066]">
                Train Upstream → Trigger Station → Boarding Station. Only crossing the physical
                trigger wakes you up.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Band 2 — The Winter Fog Reality (#101E28) */}
      <section className="bg-[#101E28] py-16 text-[#F4F6F8] lg:py-20">
        <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24">
            <div className="mb-10 max-w-3xl">
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-300">
                The Winter Fog Reality
              </div>
              <h2 className="mt-2 text-3xl lg:text-[2.5rem] font-bold tracking-tight text-[#F4F6F8]">
                Why railway ETAs fail on winter nights
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {FOG_STATS.map((item) => (
                <div
                  key={item.stat}
                  className="flex h-full flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.04] p-6"
                >
                  <div>
                    <div className="font-mono text-2xl lg:text-3xl font-bold tracking-tight text-white tabular-nums">
                      {item.stat}
                    </div>
                    <p className="mt-3 text-base leading-relaxed text-slate-200">
                      {item.description}
                    </p>
                  </div>
                  <div className="mt-5 border-t border-white/10 pt-3 text-sm text-slate-300">
                    {item.source}
                  </div>
                </div>
              ))}
            </div>
        </div>
      </section>

      {/* Band 3 — Two Ways to Use FogWatch (#FFFFFF, #how-it-works) */}
      <section id="how-it-works" className="scroll-mt-20 bg-white py-16 lg:py-20">
        <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24">
          <div className="mb-10 max-w-3xl">
            <div className="text-xs font-semibold uppercase tracking-widest text-slate-600">
              Core Capabilities
            </div>
            <h2 className="mt-2 text-3xl lg:text-[2.5rem] font-bold tracking-tight text-[#141E22]">
              Two ways to use FogWatch
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="h-full rounded-2xl border border-[#E2E4E0] bg-[#F7F7F4] p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-[#141E22] lg:text-xl">
                  Boarding Watch (&quot;Wake Me&quot;)
                </h3>
                <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800">
                  Safe to Sleep → Leave Now
                </span>
              </div>
              <p className="mt-4 text-base leading-relaxed text-[#526066]">
                Anchors your wake-up alert to an upstream physical trigger station sized to your
                real road commute (e.g., 15m campus auto vs. 75m Delhi-NCR fog crawl) and
                suppresses creeping ETA delays until the checkpoint is crossed.
              </p>
            </div>

            <div className="h-full rounded-2xl border border-[#E2E4E0] bg-[#F7F7F4] p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-[#141E22] lg:text-xl">
                  Connection Watch (&quot;Leg 1 → Leg 2&quot;)
                </h3>
                <span className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800">
                  Safe → Watch → Connection at Risk
                </span>
              </div>
              <p className="mt-4 text-base leading-relaxed text-[#526066]">
                Tracks effective transfer buffer across variable platform-change times, flags{' '}
                <span className="font-semibold text-[#141E22]">Signal Delayed (&gt;45m)</span> when
                telemetry goes quiet for &gt;45 min, and ranks the top 2 viable fallback trains when{' '}
                <span className="font-semibold text-[#141E22]">Connection at Risk</span>.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Band 4 — Built on AWS, End to End (#EEF2F5, #architecture) */}
      <section id="architecture" className="scroll-mt-20 bg-[#EEF2F5] py-16 lg:py-20">
        <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-600">
                Serverless Infrastructure
              </div>
              <h2 className="mt-2 text-3xl lg:text-[2.5rem] font-bold tracking-tight text-[#141E22]">
                Built on AWS, end to end
              </h2>
            </div>
            <span className="rounded-lg border border-[#D4DCE2] bg-white px-3.5 py-1.5 font-mono text-xs font-semibold text-[#141E22]">
              Region: ap-southeast-2
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {AWS_COMPONENTS.map((svc) => (
              <div
                key={svc.name}
                className="h-full rounded-2xl border border-[#DCE2E7] bg-white p-6"
              >
                <h3 className="text-lg font-semibold text-[#141E22] lg:text-xl">{svc.name}</h3>
                <p className="mt-2 text-base leading-relaxed text-[#526066]">{svc.detail}</p>
              </div>
            ))}
          </div>

          <p className="mt-6 text-base italic text-[#526066]">
            Planned roadmap: live road-traffic routing via Amazon Location Service and optional
            saved trips via Amazon Cognito.
          </p>
        </div>
      </section>

      {/* Band 5 — What FogWatch is not (#F7F7F4) */}
      <section className="bg-[#F7F7F4] py-16 lg:py-20">
        <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24">
          <div className="mb-10 max-w-3xl">
            <div className="text-xs font-semibold uppercase tracking-widest text-slate-600">
              Honesty &amp; Boundaries
            </div>
            <h2 className="mt-2 text-3xl lg:text-[2.5rem] font-bold tracking-tight text-[#141E22]">
              What FogWatch is not
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {HONESTY_ITEMS.map((item) => (
              <div
                key={item.title}
                className="h-full rounded-2xl border border-[#E2E4E0] bg-white p-6"
              >
                <h3 className="text-lg font-semibold text-[#141E22] lg:text-xl">{item.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-[#526066]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
