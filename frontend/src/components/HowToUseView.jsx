import React from 'react';

const PRODUCTION_BOARDING_STEPS = [
  {
    step: '01',
    title: 'Select your train corridor & boarding station',
    body: 'Choose your train and overnight boarding stop (e.g. Hijli at 02:30 AM or New Delhi at 03:20 AM).',
  },
  {
    step: '02',
    title: 'Size lead time to real road conditions',
    body: 'Set your door-to-station commute manually or via planned Amazon Location Service road routing plus platform buffer.',
  },
  {
    step: '03',
    title: 'Lock in the upstream trigger checkpoint',
    body: 'FogWatch walks backward along the corridor to select the physical station whose scheduled rail gap covers your total lead time.',
  },
  {
    step: '04',
    title: 'Suppress creeping ETAs while upstream',
    body: 'As fog pushes ETAs from 02:30 to 05:00 AM, your watch stays Safe to Sleep until the train physically reaches the trigger station.',
  },
  {
    step: '05',
    title: 'Deliver one deduplicated SNS + voice wake-up',
    body: 'On the first transition to Leave Now (or Signal Delayed >45m breach), AWS SNS sends one alert and voice synthesis speaks the wake-up.',
  },
];

const PRODUCTION_CONNECTION_STEPS = [
  {
    step: '01',
    title: 'Enter your two-leg transfer details',
    body: 'Enter Leg 1 train (name/number), boarding station, connection station, final destination, planned Leg 2 train, and transfer buffer.',
  },
  {
    step: '02',
    title: 'Compare predicted arrival + buffer against Leg 2 departure',
    body: 'FogWatch compares Leg 1 predicted arrival + transfer buffer against Leg 2 scheduled departure at the connection station.',
  },
  {
    step: '03',
    title: 'Flag stale telemetry honestly',
    body: 'If the signal goes stale (>45 min), it flags Signal Delayed (>45m) instead of pretending the connection is safe.',
  },
  {
    step: '04',
    title: 'Recommend next viable fallback trains',
    body: 'If the buffer is broken, it alerts Connection at Risk and recommends the next viable train from the connection station to the final destination.',
  },
];

const DEMO_WALKTHROUGH = [
  {
    step: '1',
    title: 'Understand what is Simulated vs. Live',
    body: 'Train positions, fog delays, and fallback schedules are marked SIMULATED. Station temperature and visibility are fetched LIVE from Open-Meteo, and persisted watches run against AWS (ap-southeast-2) DynamoDB + SNS when VITE_API_URL is configured.',
  },
  {
    step: '2',
    title: 'Read the timeline dots & status badges',
    body: 'Dark Slate marks Train Now, Amber marks your dynamic Trigger Station (which jumps upstream as you drag the commute slider), and Indigo marks your Boarding Station. Click any stop on the timeline to move the simulated train.',
  },
  {
    step: '3',
    title: 'Run the one-click winter fog presets',
    body: 'Use "Hijli 2:30 → 5:00 AM (Creeping Fog)" to watch ETAs slip while Safe to Sleep holds until Panskura, "Delhi Fog Rush (75m Traffic)" to watch the trigger jump from Ghaziabad to Aligarh, or test the Hijli → Bilaspur → Nagpur (18478 Kalinga Utkal Express → 18239 Shivnath Express) Connection Watch presets.',
  },
];

export default function HowToUseView({ onNavigate }) {
  return (
    <div className="bg-[#F7F7F4] py-12 lg:py-16">
      <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 space-y-10">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E4E0] pb-6">
          <div className="max-w-3xl">
            <div className="font-mono text-xs font-semibold uppercase tracking-widest text-[#526066]">
              Guide &amp; Product Vision
            </div>
            <h1 className="mt-2 text-3xl lg:text-[2.5rem] font-bold tracking-tight text-[#141E22]">
              How to use FogWatch
            </h1>
            <p className="mt-2 text-base lg:text-lg text-[#526066]">
              Compare the full production passenger flow with how to explore every state in the
              interactive demo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/demo')}
            className="whitespace-nowrap rounded-xl bg-[#141E22] px-6 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-[#233137]"
          >
            Open Live Demo →
          </button>
        </div>

        {/* Balanced 2-Column Side-by-Side Layout */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          {/* Left Column — Ideal Production Flow (Full Vision) */}
          <section className="flex h-full flex-col rounded-2xl border border-[#E2E4E0] bg-white p-7 lg:p-8">
            <div className="border-b border-[#E2E4E0] pb-4">
              <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#526066]">
                Full Vision
              </div>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#141E22]">
                Ideal Production Flow
              </h2>
            </div>

            <div className="mt-6 space-y-7">
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold text-[#141E22]">
                    Boarding Watch (&quot;Wake Me&quot;)
                  </h3>
                  <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-indigo-800">
                    Safe to Sleep → Leave Now
                  </span>
                </div>
                <div className="space-y-3">
                  {PRODUCTION_BOARDING_STEPS.map((item) => (
                    <div
                      key={item.step}
                      className="flex gap-3.5 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4"
                    >
                      <span className="h-fit rounded-md border border-[#E2E4E0] bg-white px-2 py-0.5 font-mono text-xs font-bold text-[#141E22]">
                        {item.step}
                      </span>
                      <div>
                        <div className="text-base font-semibold text-[#141E22]">{item.title}</div>
                        <p className="mt-1 text-sm leading-relaxed text-[#526066]">{item.body}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-t border-[#E2E4E0] pt-6">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold text-[#141E22]">
                    Connection Watch (&quot;Leg 1 → Leg 2&quot;)
                  </h3>
                  <span className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-rose-800">
                    Safe Connection → Connection at Risk
                  </span>
                </div>
                <div className="space-y-3">
                  {PRODUCTION_CONNECTION_STEPS.map((item) => (
                    <div
                      key={item.step}
                      className="flex gap-3.5 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4"
                    >
                      <span className="h-fit rounded-md border border-[#E2E4E0] bg-white px-2 py-0.5 font-mono text-xs font-bold text-[#141E22]">
                        {item.step}
                      </span>
                      <div>
                        <div className="text-base font-semibold text-[#141E22]">{item.title}</div>
                        <p className="mt-1 text-sm leading-relaxed text-[#526066]">{item.body}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Right Column — How to Use This Live Demo */}
          <section className="flex h-full flex-col justify-between rounded-2xl border border-[#E2E4E0] bg-white p-7 lg:p-8">
            <div>
              <div className="border-b border-[#E2E4E0] pb-4">
                <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#526066]">
                  Interactive Walkthrough
                </div>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#141E22]">
                  How to Use This Live Demo
                </h2>
              </div>

              <div className="mt-6 space-y-4">
                {DEMO_WALKTHROUGH.map((item) => (
                  <div
                    key={item.step}
                    className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-5"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#141E22] font-mono text-xs font-bold text-white">
                        {item.step}
                      </span>
                      <h3 className="text-lg font-semibold text-[#141E22]">{item.title}</h3>
                    </div>
                    <p className="mt-2.5 text-base leading-relaxed text-[#526066]">{item.body}</p>
                  </div>
                ))}
              </div>

              <div className="mt-6 rounded-xl border border-[#E2E4E0] bg-[#EEF2F5] p-5">
                <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#526066]">
                  Timeline Legend Quick Reference
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                  <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 border border-[#DCE2E7]">
                    <span className="h-3 w-3 rounded-full bg-[#141E22]" />
                    <span className="font-medium text-[#141E22]">Train Now</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 border border-[#DCE2E7]">
                    <span className="h-3 w-3 rounded-full bg-amber-500" />
                    <span className="font-medium text-[#141E22]">Trigger Station</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 border border-[#DCE2E7]">
                    <span className="h-3 w-3 rounded-full bg-indigo-600" />
                    <span className="font-medium text-[#141E22]">Boarding Stop</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2E4E0] pt-6">
              <p className="text-sm text-[#526066]">
                Turn on Voice Alerts in column 1 to hear checkpoint wake-up calls spoken aloud.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/demo')}
                className="whitespace-nowrap rounded-xl bg-[#141E22] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#233137]"
              >
                Try the Demo Now →
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
