import React, { useEffect, useState } from 'react';
import { fetchStationWeather } from '../weather';

export default function LiveWeatherPill({ stationCode }) {
  const [weather, setWeather] = useState({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setWeather({ status: 'loading', stationCode });

    fetchStationWeather(stationCode, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        setWeather({ status: 'ready', ...result });
      } else {
        setWeather({ status: 'unavailable', stationLabel: result.stationLabel });
      }
    });

    return () => controller.abort();
  }, [stationCode]);

  if (weather.status === 'loading') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-1 text-xs font-medium text-[#526066]">
        Checking Open-Meteo ({stationCode})...
      </span>
    );
  }

  if (weather.status !== 'ready') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-1 text-xs font-medium text-[#526066]">
        Weather unavailable
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[#E2E4E0] bg-white px-3 py-1 text-xs text-[#141E22] shadow-sm">
      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-800 border border-emerald-200">
        LIVE · Open-Meteo
      </span>
      <span className="font-mono font-semibold">{weather.summary}</span>
      <span className="text-[#526066]">({weather.stationLabel})</span>
    </span>
  );
}
