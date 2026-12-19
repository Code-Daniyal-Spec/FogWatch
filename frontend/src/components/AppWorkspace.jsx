import React, { useEffect, useMemo, useRef, useState } from 'react';
import corridorsData from '../data/corridors.json';
import {
  createWakeLockController,
  startLoopingAlarm,
  stopAlarm,
  unlockAudioAndSpeech,
} from '../utils/alarm';
import {
  createTrip,
  estimateCommute,
  evaluateBoardingWatch,
  evaluateConnectionWatch,
  fetchTrainStatus,
  findTriggerStation,
  getTrip,
} from '../utils/api';
import { deleteSavedTrip, loadSavedTrips, saveUserTrip } from '../utils/savedTrips';
import { formatDataSourceLabel, getDataSourceStyle } from '../utils/statusLabels';
import LiveWeatherPill from './LiveWeatherPill';

const ALL_CORRIDORS = corridorsData.corridors || [];
const ALL_STATIONS = (() => {
  const map = new Map();
  ALL_CORRIDORS.forEach((c) => {
    c.stops.forEach((s) => {
      if (!map.has(s.code)) {
        map.set(s.code, s);
      }
    });
  });
  return Array.from(map.values());
})();

function matchCorridor(trainQuery) {
  const raw = String(trainQuery || '').trim();
  if (!raw) return null;
  const fiveDigit = /\b(\d{5})\b/.exec(raw);
  if (fiveDigit) {
    const exact = ALL_CORRIDORS.find((c) => c.train_number === fiveDigit[1]);
    if (exact) return exact;
  }
  const lower = raw.toLowerCase();
  return (
    ALL_CORRIDORS.find(
      (c) =>
        c.train_number.toLowerCase() === lower ||
        (lower.length >= 4 && c.train_name.toLowerCase().includes(lower))
    ) || null
  );
}

function extractFiveDigitTrainNo(text) {
  const m = /\b(\d{5})\b/.exec(String(text || ''));
  return m ? m[1] : '';
}

function extractStationCode(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';
  const paren = /\(([A-Z0-9]{1,5})\)/.exec(raw.toUpperCase());
  if (paren) return paren[1];
  const byCode = ALL_STATIONS.find((s) => s.code === raw.toUpperCase());
  if (byCode) return byCode.code;
  const byName = ALL_STATIONS.find((s) => s.name.toLowerCase() === raw.toLowerCase());
  if (byName) return byName.code;
  const cleaned = raw.replace(/[^A-Za-z]/g, '').toUpperCase();
  return cleaned.slice(0, 4) || 'STN';
}

function normalizeLiveRoute(rawRoute) {
  if (!Array.isArray(rawRoute) || rawRoute.length === 0) return [];
  let prevOffset = 0;
  return rawRoute
    .filter((s) => s && typeof s.code === 'string' && s.code.trim())
    .map((s, idx) => {
      const code = s.code.trim().toUpperCase();
      const name = typeof s.name === 'string' && s.name.trim() ? s.name.trim() : code;
      let offsetMin;
      if (typeof s.offset_min === 'number' && Number.isFinite(s.offset_min)) {
        offsetMin = idx === 0 ? 0 : Math.max(prevOffset, Math.round(s.offset_min));
      } else if (typeof s.distance_km === 'number' && Number.isFinite(s.distance_km)) {
        offsetMin = idx === 0 ? 0 : Math.max(prevOffset, Math.round(s.distance_km));
      } else {
        offsetMin = idx === 0 ? 0 : prevOffset + 20;
      }
      prevOffset = offsetMin;

      const scheduledTime =
        typeof s.scheduled_arrival === 'string' && s.scheduled_arrival.includes(':')
          ? s.scheduled_arrival
          : '--:--';

      return {
        code,
        name,
        offset_min: offsetMin,
        distance_km: typeof s.distance_km === 'number' ? s.distance_km : undefined,
        scheduled_time: scheduledTime,
      };
    });
}

function resolveStopFromList(input, stops) {
  const raw = String(input || '').trim();
  if (!raw || !Array.isArray(stops) || stops.length === 0) return null;

  const upper = raw.toUpperCase();
  const paren = /\(([A-Z0-9]{1,5})\)/.exec(upper);
  if (paren) {
    const byParen = stops.find((s) => s.code === paren[1]);
    if (byParen) return byParen;
  }

  const byExactCode = stops.find((s) => s.code === upper);
  if (byExactCode) return byExactCode;

  const lower = raw.toLowerCase();
  const byExactName = stops.find((s) => s.name.toLowerCase() === lower);
  if (byExactName) return byExactName;

  if (lower.length >= 3) {
    const byPrefix = stops.find((s) => s.name.toLowerCase().startsWith(lower));
    if (byPrefix) return byPrefix;
    const bySubstring = stops.find((s) => s.name.toLowerCase().includes(lower));
    if (bySubstring) return bySubstring;
  }

  return null;
}

function buildSyntheticStops(boardingCode, boardingLabel, currentCode) {
  const base = [
    { code: 'UP3', name: 'Upstream Sector (-110m)', offset_min: 0, scheduled_time: '--:--' },
    { code: 'UP2', name: 'Upstream Junction (-70m)', offset_min: 40, scheduled_time: '--:--' },
    { code: 'UP1', name: 'Approach Checkpoint (-45m)', offset_min: 65, scheduled_time: '--:--' },
    {
      code: boardingCode,
      name: boardingLabel || boardingCode,
      offset_min: 110,
      scheduled_time: '--:--',
    },
  ];
  if (currentCode && !base.some((s) => s.code === currentCode) && currentCode !== 'UNKNOWN') {
    base[0] = {
      code: currentCode,
      name: `Live Position (${currentCode})`,
      offset_min: 0,
      scheduled_time: '--:--',
    };
  }
  return base;
}

function minutesToTimeStr(mins) {
  const safe = ((Number(mins) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(safe / 60)).padStart(2, '0');
  const mm = String(safe % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function timeStrToMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

const FETCH_COOLDOWN_MS = 15000;
const POLL_INTERVAL_MS = 60000;

export default function AppWorkspace({ user, onSignIn, onNavigate }) {
  const [mode, setMode] = useState('boarding');

  // Saved trips (signed-in users)
  const [savedTrips, setSavedTrips] = useState([]);
  const [saveFeedback, setSaveFeedback] = useState('');

  // Boarding Watch inputs — intentionally blank on initial load
  const [boardingTrainInput, setBoardingTrainInput] = useState('');
  const [boardingStationInput, setBoardingStationInput] = useState('');
  const [roadTravelMin, setRoadTravelMin] = useState(35);
  const [boardingBufferMin, setBoardingBufferMin] = useState(15);
  const [loopingBoardingVoice, setLoopingBoardingVoice] = useState(true);

  // Lookup state & fetch guards (prevents rapid double-clicks / quota drain)
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState(null);
  const [liveRoute, setLiveRoute] = useState([]);
  const [lookupNote, setLookupNote] = useState('');
  const isFetchingRef = useRef(false);
  const isStartingRef = useRef(false);
  const lastFetchAtRef = useRef(0);
  const latestPollRef = useRef(null);

  // Location / Live Traffic state
  const [isLocating, setIsLocating] = useState(false);
  const [commuteEstimate, setCommuteEstimate] = useState(null);
  const [locationError, setLocationError] = useState('');

  // Connection Watch inputs — intentionally blank on initial load (NO boarding station field)
  const [connTrain1, setConnTrain1] = useState('');
  const [connStation, setConnStation] = useState('');
  const [connTrain2, setConnTrain2] = useState('');
  const [connDestination, setConnDestination] = useState('');
  const [connLeg1ArrStr, setConnLeg1ArrStr] = useState('');
  const [connLeg2DepStr, setConnLeg2DepStr] = useState('');
  const [connBufferMin, setConnBufferMin] = useState(25);
  const [connVoiceEnabled, setConnVoiceEnabled] = useState(true);

  // Active watch & polling state
  const [isWatching, setIsWatching] = useState(false);
  const [isPollingNow, setIsPollingNow] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [lastPolledAt, setLastPolledAt] = useState('');
  const [activeTripId, setActiveTripId] = useState(null);

  // Live telemetry snapshot
  const [liveStopCode, setLiveStopCode] = useState('');
  const [liveDelayMin, setLiveDelayMin] = useState(0);
  const [liveAgeMin, setLiveAgeMin] = useState(0);
  const [liveDataSource, setLiveDataSource] = useState('SIMULATED');
  const [liveProvider, setLiveProvider] = useState('simulator');
  const [watchError, setWatchError] = useState('');

  // Active looping alarm banner state
  const [alarmBanner, setAlarmBanner] = useState(null);
  const alarmDismissedRef = useRef(false);

  const wakeLockRef = useRef(null);

  // Effect 1: Wake Lock setup & unmount cleanup (no API calls)
  useEffect(() => {
    wakeLockRef.current = createWakeLockController((locked) => setWakeLockActive(locked));
    return () => {
      stopAlarm();
      wakeLockRef.current?.stop();
    };
  }, []);

  // Effect 2: Load signed-in user's saved trips from localStorage (no API calls)
  useEffect(() => {
    if (user) {
      setSavedTrips(loadSavedTrips(user));
    } else {
      setSavedTrips([]);
    }
  }, [user]);

  // Effect 3: 60-second polling interval ONLY while isWatching === true, with guaranteed cleanup
  useEffect(() => {
    if (!isWatching) return undefined;
    const intervalId = setInterval(() => {
      latestPollRef.current?.();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [isWatching]);

  const matchedCorridor = useMemo(() => matchCorridor(boardingTrainInput), [boardingTrainInput]);
  const boardingRouteSuggestions = useMemo(() => {
    if (liveRoute.length > 0) return liveRoute;
    if (matchedCorridor?.stops?.length) return matchedCorridor.stops;
    return ALL_STATIONS;
  }, [liveRoute, matchedCorridor]);

  const getCooldownRemainingSec = () => {
    const elapsed = Date.now() - lastFetchAtRef.current;
    if (elapsed >= FETCH_COOLDOWN_MS) return 0;
    return Math.ceil((FETCH_COOLDOWN_MS - elapsed) / 1000);
  };

  const handleLookupTrain = async (rawInput, targetMode = mode) => {
    const trainNo = extractFiveDigitTrainNo(rawInput);
    if (!trainNo) {
      setLookupNote(
        'Enter a 5-digit Indian Railways train number (e.g., 12860 or 12130) and click Lookup.'
      );
      return null;
    }

    if (isFetchingRef.current) {
      return null;
    }

    const remainingSec = getCooldownRemainingSec();
    if (remainingSec > 0) {
      setLookupNote(`Cooldown active — wait ${remainingSec}s before fetching again.`);
      return null;
    }

    isFetchingRef.current = true;
    lastFetchAtRef.current = Date.now();
    setIsLookingUp(true);
    setLookupNote('');
    unlockAudioAndSpeech();
    try {
      const live = await fetchTrainStatus(trainNo);
      const nextSource = live.data_source || live.source || 'SIMULATED';
      const nextProvider = live.provider || 'simulator';
      const nextRoute = normalizeLiveRoute(live.route);
      const nextStopCode = (live.current_station_code || '').trim().toUpperCase();
      const nextDelay = typeof live.delay_minutes === 'number' ? live.delay_minutes : 0;
      const nextAge = nextSource === 'STALE' ? 48 : 2;

      setLookupResult(live);
      if (nextRoute.length > 0) {
        setLiveRoute(nextRoute);
      } else {
        setLiveRoute([]);
      }
      setLiveStopCode(nextStopCode);
      setLiveDelayMin(nextDelay);
      setLiveAgeMin(nextAge);
      setLiveDataSource(nextSource);
      setLiveProvider(nextProvider);
      setLastPolledAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      setLookupNote(
        `Train ${trainNo} located at ${nextStopCode || 'route start'} (+${nextDelay}m) via ${formatDataSourceLabel(
          nextSource
        )}${nextRoute.length ? ` · ${nextRoute.length} stops loaded` : ''}.`
      );
      if (targetMode === 'connection') {
        const matchedConn = corridorsData.connection_presets?.[0];
        if (matchedConn && trainNo === '18478' && !connLeg1ArrStr) {
          setConnLeg1ArrStr(minutesToTimeStr(matchedConn.leg1_arr_min));
        }
      } else if (boardingStationInput.trim()) {
        const candidateStops =
          nextRoute.length > 0
            ? nextRoute
            : matchedCorridor?.stops?.length
              ? matchedCorridor.stops
              : buildSyntheticStops(
                  extractStationCode(boardingStationInput),
                  boardingStationInput.trim(),
                  nextStopCode
                );
        const matchedBoarding = resolveStopFromList(boardingStationInput, candidateStops);
        if (matchedBoarding) {
          const safeCurrent = candidateStops.some((s) => s.code === nextStopCode)
            ? nextStopCode
            : candidateStops[0].code;
          const freshEval = evaluateBoardingWatch({
            stops: candidateStops,
            boarding_code: matchedBoarding.code,
            road_travel_min: roadTravelMin,
            station_buffer_min: boardingBufferMin,
            current_stop_code: safeCurrent,
            delay_min: nextDelay,
            last_update_age_min: nextAge,
          });
          if (freshEval.state === 'LEAVE_NOW') {
            alarmDismissedRef.current = false;
            maybeTriggerAlarm('boarding', freshEval, connectionEvaluation, matchedBoarding);
          }
        }
      }
      return live;
    } catch (err) {
      setLookupNote(err?.message || 'Unable to look up train status right now.');
      return null;
    } finally {
      isFetchingRef.current = false;
      setIsLookingUp(false);
    }
  };

  const hasBoardingReady =
    Boolean(boardingTrainInput.trim()) && Boolean(boardingStationInput.trim());

  const activeStops = useMemo(() => {
    if (!hasBoardingReady) return [];
    if (liveRoute.length > 0) {
      const matchedInLive = resolveStopFromList(boardingStationInput, liveRoute);
      if (matchedInLive) return liveRoute;
    }
    if (matchedCorridor) {
      const matchedInCorridor = resolveStopFromList(boardingStationInput, matchedCorridor.stops);
      if (matchedInCorridor) return matchedCorridor.stops;
    }
    if (liveRoute.length > 0) return liveRoute;
    const fallbackCode = extractStationCode(boardingStationInput);
    return buildSyntheticStops(fallbackCode, boardingStationInput.trim(), liveStopCode);
  }, [hasBoardingReady, liveRoute, matchedCorridor, boardingStationInput, liveStopCode]);

  const boardingStopObj = useMemo(() => {
    if (!activeStops.length) return null;
    return (
      resolveStopFromList(boardingStationInput, activeStops) ||
      activeStops[activeStops.length - 1]
    );
  }, [activeStops, boardingStationInput]);

  const resolvedBoardingCode = useMemo(
    () => boardingStopObj?.code || extractStationCode(boardingStationInput),
    [boardingStopObj, boardingStationInput]
  );

  const triggerCalc = useMemo(() => {
    if (!hasBoardingReady || !boardingStopObj || !activeStops.length) return null;
    return findTriggerStation(
      activeStops,
      boardingStopObj.code,
      roadTravelMin,
      boardingBufferMin
    );
  }, [hasBoardingReady, activeStops, boardingStopObj, roadTravelMin, boardingBufferMin]);

  const boardingEvaluation = useMemo(() => {
    if (!hasBoardingReady || !boardingStopObj || !activeStops.length) return null;
    const safeCurrent = activeStops.some((s) => s.code === liveStopCode)
      ? liveStopCode
      : activeStops[0].code;
    return evaluateBoardingWatch({
      stops: activeStops,
      boarding_code: boardingStopObj.code,
      road_travel_min: roadTravelMin,
      station_buffer_min: boardingBufferMin,
      current_stop_code: safeCurrent,
      delay_min: liveDelayMin,
      last_update_age_min: liveAgeMin,
    });
  }, [
    hasBoardingReady,
    activeStops,
    boardingStopObj,
    roadTravelMin,
    boardingBufferMin,
    liveStopCode,
    liveDelayMin,
    liveAgeMin,
  ]);

  const hasConnectionReady =
    Boolean(connTrain1.trim()) &&
    Boolean(connStation.trim()) &&
    Boolean(connTrain2.trim()) &&
    Boolean(connDestination.trim());

  const parsedConnLeg1Arr = timeStrToMinutes(connLeg1ArrStr) ?? 1257;
  const parsedConnLeg2DepRaw = timeStrToMinutes(connLeg2DepStr) ?? 1345;
  const effectiveConnLeg2Dep =
    parsedConnLeg2DepRaw < parsedConnLeg1Arr
      ? parsedConnLeg2DepRaw + 1440
      : parsedConnLeg2DepRaw;

  const connFallbacks = useMemo(() => {
    const connCode = extractStationCode(connStation) || 'JCT';
    const destCode = extractStationCode(connDestination) || 'DST';
    const baseList =
      connCode === 'BSP'
        ? corridorsData.connection_presets?.[0]?.fallback_trains || []
        : corridorsData.fallback_trains || [];
    return baseList.map((t) => ({
      ...t,
      origin: connCode,
      destination: destCode,
    }));
  }, [connStation, connDestination]);

  const connectionEvaluation = useMemo(() => {
    if (!hasConnectionReady) return null;
    return evaluateConnectionWatch({
      leg1_arr_min: parsedConnLeg1Arr,
      leg2_dep_min: effectiveConnLeg2Dep,
      transfer_min: connBufferMin,
      delay_min: liveDelayMin,
      last_update_age_min: liveAgeMin,
      fallback_trains: connFallbacks,
    });
  }, [
    hasConnectionReady,
    parsedConnLeg1Arr,
    effectiveConnLeg2Dep,
    connBufferMin,
    liveDelayMin,
    liveAgeMin,
    connFallbacks,
  ]);

  const stopWatchingSession = async () => {
    setIsWatching(false);
    stopAlarm();
    setAlarmBanner(null);
    await wakeLockRef.current?.stop();
  };

  const handleDismissAlarm = async () => {
    alarmDismissedRef.current = true;
    stopAlarm();
    setAlarmBanner(null);
    setIsWatching(false);
    await wakeLockRef.current?.stop();
  };

  const maybeTriggerAlarm = (currentMode, bEval, cEval, overrideBoardingStop = null) => {
    if (alarmDismissedRef.current) return;
    const targetBoarding = overrideBoardingStop || boardingStopObj;

    if (currentMode === 'boarding' && bEval && bEval.state === 'LEAVE_NOW' && targetBoarding) {
      const headline = `Leave Now for ${targetBoarding.name}`;
      const trainLabel = extractFiveDigitTrainNo(boardingTrainInput) || boardingTrainInput.trim();
      const spoken = `FogWatch wake up alarm. Train ${trainLabel} has reached checkpoint ${bEval.trigger_station.name}. Leave now for ${targetBoarding.name}.`;
      setAlarmBanner({
        mode: 'boarding',
        headline,
        detail: bEval.reason,
      });
      if (loopingBoardingVoice) {
        startLoopingAlarm(() => spoken);
      }
    } else if (currentMode === 'connection' && cEval && cEval.state === 'AT_RISK') {
      const nextTrain = cEval.fallbacks?.[0];
      const nextText = nextTrain
        ? `Next available train from ${connStation} to ${connDestination} is ${nextTrain.train_number} ${nextTrain.train_name} departing at ${nextTrain.dep_time}.`
        : `Check enquiry at ${connStation} for the next departure to ${connDestination}.`;
      const headline = `Connection at Risk at ${connStation}`;
      const spoken = `FogWatch connection alert. ${connTrain1} is delayed by ${liveDelayMin} minutes and risks missing ${connTrain2} at ${connStation}. ${nextText}`;
      setAlarmBanner({
        mode: 'connection',
        headline,
        detail: `${cEval.reason} ${nextText}`,
      });
      if (connVoiceEnabled) {
        startLoopingAlarm(() => spoken);
      }
    }
  };

  const executeLivePoll = async (tripIdForSession, currentMode, { enforceCooldown = true } = {}) => {
    if (isFetchingRef.current) return;

    if (enforceCooldown) {
      const remainingSec = getCooldownRemainingSec();
      if (remainingSec > 0) {
        setWatchError(`Recently checked — wait ${remainingSec}s before polling again.`);
        return;
      }
    }

    isFetchingRef.current = true;
    lastFetchAtRef.current = Date.now();
    setIsPollingNow(true);
    setWatchError('');
    try {
      let nextStop = liveStopCode;
      let nextDelay = liveDelayMin;
      let nextAge = liveAgeMin;
      let nextSource = 'SIMULATED';
      let nextProvider = 'simulator';

      let nextRoute = liveRoute;
      if (tripIdForSession) {
        const refreshed = await getTrip(tripIdForSession);
        nextSource = refreshed.data_source || refreshed.trip?.data_source || 'SIMULATED';
        nextProvider = refreshed.provider || refreshed.trip?.provider || 'simulator';
        if (Array.isArray(refreshed.live_status?.route) && refreshed.live_status.route.length > 0) {
          nextRoute = normalizeLiveRoute(refreshed.live_status.route);
          setLiveRoute(nextRoute);
        }
        if (refreshed.trip?.current_stop_code) {
          nextStop = refreshed.trip.current_stop_code;
        }
        if (typeof refreshed.trip?.delay_min === 'number') {
          nextDelay = refreshed.trip.delay_min;
        }
        if (typeof refreshed.trip?.last_update_age_min === 'number') {
          nextAge = refreshed.trip.last_update_age_min;
        }
      } else {
        const trainNo = extractFiveDigitTrainNo(
          currentMode === 'boarding' ? boardingTrainInput : connTrain1
        );
        const live = await fetchTrainStatus(trainNo || '00000');
        nextSource = live.data_source || live.source || 'SIMULATED';
        nextProvider = live.provider || 'simulator';
        if (Array.isArray(live.route) && live.route.length > 0) {
          nextRoute = normalizeLiveRoute(live.route);
          setLiveRoute(nextRoute);
        }
        if (live.current_station_code) {
          nextStop = live.current_station_code.trim().toUpperCase();
        }
        if (typeof live.delay_minutes === 'number') {
          nextDelay = live.delay_minutes;
        }
        nextAge = nextSource === 'STALE' ? 48 : 1;
      }

      setLiveStopCode(nextStop);
      setLiveDelayMin(nextDelay);
      setLiveAgeMin(nextAge);
      setLiveDataSource(nextSource);
      setLiveProvider(nextProvider);
      setLastPolledAt(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );

      const evalStops = nextRoute.length > 0 ? nextRoute : activeStops;
      const evalBoardingStop =
        resolveStopFromList(boardingStationInput, evalStops) || boardingStopObj;

      if (currentMode === 'boarding' && evalBoardingStop && evalStops.length) {
        const safeCurrent = evalStops.some((s) => s.code === nextStop)
          ? nextStop
          : evalStops[0].code;
        const freshEval = evaluateBoardingWatch({
          stops: evalStops,
          boarding_code: evalBoardingStop.code,
          road_travel_min: roadTravelMin,
          station_buffer_min: boardingBufferMin,
          current_stop_code: safeCurrent,
          delay_min: nextDelay,
          last_update_age_min: nextAge,
        });
        maybeTriggerAlarm('boarding', freshEval, connectionEvaluation, evalBoardingStop);
      } else if (currentMode === 'connection' && hasConnectionReady) {
        const freshConnEval = evaluateConnectionWatch({
          leg1_arr_min: parsedConnLeg1Arr,
          leg2_dep_min: effectiveConnLeg2Dep,
          transfer_min: connBufferMin,
          delay_min: nextDelay,
          last_update_age_min: nextAge,
          fallback_trains: connFallbacks,
        });
        maybeTriggerAlarm('connection', boardingEvaluation, freshConnEval);
      }
    } catch (err) {
      setWatchError(err?.message || 'Live status check encountered an error; retrying in 60s.');
    } finally {
      isFetchingRef.current = false;
      setIsPollingNow(false);
    }
  };

  latestPollRef.current = () => {
    executeLivePoll(activeTripId, mode, { enforceCooldown: true });
  };

  const handleStartWatching = async () => {
    if (isStartingRef.current || isFetchingRef.current || isWatching) return;

    if (mode === 'boarding' && !hasBoardingReady) {
      setWatchError('Please enter both a train number/name and your boarding station first.');
      return;
    }
    if (mode === 'connection' && !hasConnectionReady) {
      setWatchError(
        'Please enter Train 1, connection station, planned Train 2, and final destination first.'
      );
      return;
    }

    isStartingRef.current = true;
    try {
      unlockAudioAndSpeech();
      alarmDismissedRef.current = false;
      setAlarmBanner(null);
      setWatchError('');

      await wakeLockRef.current?.start();
      setIsWatching(true);

      let createdTripId = null;
      try {
        if (
          mode === 'boarding' &&
          matchedCorridor &&
          boardingStopObj &&
          matchedCorridor.stops.some((s) => s.code === boardingStopObj.code)
        ) {
          const startStop = matchedCorridor.stops.some((s) => s.code === liveStopCode)
            ? liveStopCode
            : matchedCorridor.stops[0].code;
          const created = await createTrip({
            mode: 'boarding',
            corridor_id: matchedCorridor.id,
            boarding_code: boardingStopObj.code,
            road_travel_min: roadTravelMin,
            station_buffer_min: boardingBufferMin,
            current_stop_code: startStop,
            delay_min: liveDelayMin,
            last_update_age_min: liveAgeMin,
          });
          createdTripId = created.trip?.tripId || null;
        } else if (mode === 'connection') {
          const created = await createTrip({
            mode: 'connection',
            leg1_train_number: extractFiveDigitTrainNo(connTrain1) || '18478',
            leg1_arr_min: parsedConnLeg1Arr,
            leg2_dep_min: effectiveConnLeg2Dep,
            transfer_min: connBufferMin,
            delay_min: liveDelayMin,
            last_update_age_min: liveAgeMin,
          });
          createdTripId = created.trip?.tripId || null;
        }
      } catch {
        createdTripId = null;
      }

      setActiveTripId(createdTripId);

      // Only fire an immediate live fetch if not within the 15s cooldown (e.g. just clicked Lookup)
      if (getCooldownRemainingSec() === 0) {
        await executeLivePoll(createdTripId, mode, { enforceCooldown: false });
      } else if (mode === 'boarding' && boardingEvaluation) {
        maybeTriggerAlarm('boarding', boardingEvaluation, connectionEvaluation);
      } else if (mode === 'connection' && connectionEvaluation) {
        maybeTriggerAlarm('connection', boardingEvaluation, connectionEvaluation);
      }
    } finally {
      isStartingRef.current = false;
    }
  };

  const handleAllowLocation = () => {
    setLocationError('');
    if (!boardingStationInput.trim()) {
      setLocationError('Enter your boarding station first so FogWatch can route traffic to it.');
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setLocationError('Geolocation is not supported in this browser. Adjust road commute below.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const code = extractStationCode(boardingStationInput);
          const res = await estimateCommute(pos.coords.latitude, pos.coords.longitude, code);
          const clamped = Math.max(15, Math.min(120, Number(res.commute_minutes) || 35));
          setRoadTravelMin(clamped);
          setCommuteEstimate(res);
        } catch (err) {
          setLocationError(err?.message || 'Could not calculate live traffic commute.');
        } finally {
          setIsLocating(false);
        }
      },
      (err) => {
        setIsLocating(false);
        if (err.code === 1) {
          setLocationError('Location permission denied — use the commute slider below.');
        } else {
          setLocationError('Unable to acquire GPS fix — use the commute slider below.');
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleSaveCurrentTrip = () => {
    if (!user) return;
    let payload;
    if (mode === 'boarding') {
      if (!hasBoardingReady) {
        setSaveFeedback('Enter train and boarding station to save.');
        setTimeout(() => setSaveFeedback(''), 3000);
        return;
      }
      const trainShort = extractFiveDigitTrainNo(boardingTrainInput) || boardingTrainInput.trim();
      payload = {
        mode: 'boarding',
        label: `${trainShort} → ${resolvedBoardingCode}`,
        boardingTrainInput,
        boardingStationInput,
        roadTravelMin,
        boardingBufferMin,
        loopingBoardingVoice,
      };
    } else {
      if (!hasConnectionReady) {
        setSaveFeedback('Fill connection fields to save.');
        setTimeout(() => setSaveFeedback(''), 3000);
        return;
      }
      const t1 = extractFiveDigitTrainNo(connTrain1) || connTrain1.trim();
      const t2 = extractFiveDigitTrainNo(connTrain2) || connTrain2.trim();
      const cCode = extractStationCode(connStation) || connStation.trim();
      payload = {
        mode: 'connection',
        label: `${t1} → ${cCode} → ${t2}`,
        connTrain1,
        connStation,
        connTrain2,
        connDestination,
        connLeg1ArrStr,
        connLeg2DepStr,
        connBufferMin,
        connVoiceEnabled,
      };
    }
    const updated = saveUserTrip(user, payload);
    setSavedTrips(updated);
    setSaveFeedback(`Saved "${payload.label}"`);
    setTimeout(() => setSaveFeedback(''), 3000);
  };

  const handleApplySavedTrip = async (item) => {
    await stopWatchingSession();
    if (item.mode === 'boarding') {
      setMode('boarding');
      setBoardingTrainInput(item.boardingTrainInput || '');
      setBoardingStationInput(item.boardingStationInput || '');
      setRoadTravelMin(item.roadTravelMin ?? 35);
      setBoardingBufferMin(item.boardingBufferMin ?? 15);
      setLoopingBoardingVoice(item.loopingBoardingVoice ?? true);
    } else {
      setMode('connection');
      setConnTrain1(item.connTrain1 || '');
      setConnStation(item.connStation || '');
      setConnTrain2(item.connTrain2 || '');
      setConnDestination(item.connDestination || '');
      setConnLeg1ArrStr(item.connLeg1ArrStr || '');
      setConnLeg2DepStr(item.connLeg2DepStr || '');
      setConnBufferMin(item.connBufferMin ?? 25);
      setConnVoiceEnabled(item.connVoiceEnabled ?? true);
    }
  };

  const handleDeleteTrip = (id) => {
    if (!user) return;
    setSavedTrips(deleteSavedTrip(user, id));
  };

  const handleModeSwitch = async (nextMode) => {
    if (nextMode === mode) return;
    await stopWatchingSession();
    setWatchError('');
    setLookupNote('');
    setMode(nextMode);
  };

  const currentStopObj = activeStops.find((s) => s.code === liveStopCode) || activeStops[0] || null;
  const showBoardingPanel = hasBoardingReady && (isWatching || Boolean(lookupResult) || Boolean(triggerCalc));
  const showConnectionPanel = hasConnectionReady && (isWatching || Boolean(lookupResult) || Boolean(connectionEvaluation));
  const connWeatherCode = extractStationCode(connStation);

  return (
    <div className="w-full max-w-none mx-auto px-6 sm:px-10 lg:px-16 xl:px-24 pt-10 pb-14 space-y-6">
      {/* Workspace Header & Mode Tabs */}
      <div className="flex flex-col gap-4 border-b border-[#E2E4E0] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
              FogWatch Travel Companion
            </h1>
            <span className="rounded-md border border-[#E2E4E0] bg-white px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-slate-700">
              {user ? 'Signed-In Workspace' : 'Guest Workspace'}
            </span>
            {wakeLockActive && (
              <span className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900">
                Screen Wake Lock Active
              </span>
            )}
          </div>
          <p className="mt-2 text-base leading-relaxed text-slate-700">
            Enter any train number and station to calculate your physical checkpoint, keep your
            screen awake, and poll live status every 60 seconds.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Travel Watch Mode"
          className="inline-flex shrink-0 rounded-xl border border-[#E2E4E0] bg-white p-1.5 shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'boarding'}
            onClick={() => handleModeSwitch('boarding')}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-[15px] font-semibold transition ${
              mode === 'boarding'
                ? 'bg-[#141E22] text-white'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            Boarding Watch
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'connection'}
            onClick={() => handleModeSwitch('connection')}
            className={`whitespace-nowrap rounded-lg px-4 py-2 text-[15px] font-semibold transition ${
              mode === 'connection'
                ? 'bg-[#141E22] text-white'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            Connection Watch
          </button>
        </div>
      </div>

      {/* Active Looping Alarm Dismiss Banner */}
      {alarmBanner && (
        <section
          role="alertdialog"
          aria-labelledby="fogwatch-alarm-title"
          className="rounded-2xl border-2 border-rose-500 bg-rose-50 p-6 shadow-lg"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <div className="inline-flex items-center rounded-md bg-rose-600 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-white">
                Active Voice Alarm Looping
              </div>
              <h2 id="fogwatch-alarm-title" className="text-2xl font-bold text-slate-900">
                {alarmBanner.headline}
              </h2>
              <p className="text-base leading-relaxed text-rose-950">{alarmBanner.detail}</p>
            </div>
            <button
              type="button"
              onClick={handleDismissAlarm}
              className="whitespace-nowrap rounded-xl bg-rose-700 px-6 py-4 text-base font-bold text-white shadow-md transition hover:bg-rose-800"
            >
              I&apos;m Awake — Dismiss Alarm
            </button>
          </div>
        </section>
      )}

      {/* Saved / Frequent Trips Bar */}
      {user ? (
        <section className="rounded-2xl border border-[#E2E4E0] bg-white px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                Saved Trips:
              </span>
              {savedTrips.length === 0 ? (
                <span className="text-[15px] text-slate-600">
                  No saved trips yet — enter a trip below and click Save Trip for one-click
                  autofill.
                </span>
              ) : (
                savedTrips.map((item) => (
                  <div
                    key={item.id}
                    className="inline-flex items-center rounded-lg border border-[#E2E4E0] bg-[#F7F7F4] text-sm font-semibold text-slate-900"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplySavedTrip(item)}
                      className="rounded-l-lg px-3 py-1.5 transition hover:bg-[#ECEEE9]"
                    >
                      <span className="mr-1.5 font-mono text-xs uppercase text-slate-600">
                        {item.mode === 'boarding' ? 'BRD' : 'CON'}
                      </span>
                      {item.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTrip(item.id)}
                      aria-label={`Delete saved trip ${item.label}`}
                      className="rounded-r-lg border-l border-[#E2E4E0] px-2.5 py-1.5 text-slate-600 transition hover:bg-rose-50 hover:text-rose-800"
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {saveFeedback && (
                <span className="text-sm font-medium text-emerald-800">{saveFeedback}</span>
              )}
              <button
                type="button"
                onClick={handleSaveCurrentTrip}
                className="whitespace-nowrap rounded-lg border border-[#E2E4E0] bg-[#F7F7F4] px-3.5 py-2 text-sm font-semibold text-slate-900 transition hover:bg-[#ECEEE9]"
              >
                + Save Trip
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E4E0] bg-white px-5 py-3.5 text-[15px] text-slate-700">
          <span>Sign in to save &amp; autofill your frequent trips.</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onSignIn}
              className="font-semibold text-slate-900 underline underline-offset-4 hover:text-slate-700"
            >
              Sign In
            </button>
            <span className="text-[#E2E4E0]">|</span>
            <button
              type="button"
              onClick={() => onNavigate('/demo')}
              className="text-sm font-semibold text-slate-700 hover:text-slate-900"
            >
              Want instant presets? Open Live Demo (Judges) →
            </button>
          </div>
        </section>
      )}

      {/* Optional Datalist Suggestions (Never locks user to a dropdown) */}
      <datalist id="fogwatch-boarding-route-stops">
        {boardingRouteSuggestions.map((s) => (
          <option key={s.code} value={`${s.name} (${s.code})`} />
        ))}
      </datalist>
      <datalist id="fogwatch-all-stations">
        {ALL_STATIONS.map((s) => (
          <option key={s.code} value={`${s.name} (${s.code})`} />
        ))}
      </datalist>

      {mode === 'boarding' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Boarding Watch Form */}
          <section className="space-y-5 rounded-2xl border border-[#E2E4E0] bg-white p-6 lg:col-span-5">
            <div className="border-b border-[#E2E4E0] pb-3.5">
              <h2 className="text-xl font-bold text-slate-900">Boarding Watch Setup</h2>
              <p className="mt-1 text-[15px] leading-relaxed text-slate-700">
                Enter your train number and boarding station to compute your physical wake-up
                checkpoint.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="app-boarding-train"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                >
                  Train Number or Name
                </label>
                <div className="flex gap-2">
                  <input
                    id="app-boarding-train"
                    type="text"
                    disabled={isWatching}
                    value={boardingTrainInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      if (
                        lookupResult?.train_number &&
                        extractFiveDigitTrainNo(nextVal) !== lookupResult.train_number
                      ) {
                        setLiveRoute([]);
                      }
                      setBoardingTrainInput(nextVal);
                      setWatchError('');
                    }}
                    placeholder="e.g., 12860 or 12130"
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    disabled={isLookingUp || isWatching || !boardingTrainInput.trim()}
                    onClick={() => handleLookupTrain(boardingTrainInput, 'boarding')}
                    className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-[#ECEEE9] disabled:opacity-50"
                  >
                    {isLookingUp ? 'Looking up...' : 'Lookup'}
                  </button>
                </div>
                {lookupNote && (
                  <p className="mt-1.5 text-sm text-slate-700">{lookupNote}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="app-boarding-station"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                >
                  Boarding Station
                </label>
                <input
                  id="app-boarding-station"
                  type="text"
                  list="fogwatch-boarding-route-stops"
                  disabled={isWatching}
                  value={boardingStationInput}
                  onChange={(e) => {
                    setBoardingStationInput(e.target.value);
                    setCommuteEstimate(null);
                    setWatchError('');
                  }}
                  placeholder="e.g., Hijli (HIJ) or New Delhi (NDLS)"
                  className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                />
              </div>

              {/* Location & Commute Lead Time */}
              <div className="space-y-3 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Road Commute{resolvedBoardingCode ? ` to ${resolvedBoardingCode}` : ''}
                    </div>
                    <div className="mt-0.5 text-base font-bold text-slate-900">
                      <span className="font-mono">{roadTravelMin} min</span>{' '}
                      <span className="text-sm font-normal text-slate-600">
                        (+ {boardingBufferMin} min station buffer)
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isLocating || isWatching}
                    onClick={handleAllowLocation}
                    className="whitespace-nowrap rounded-lg border border-[#E2E4E0] bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 shadow-sm transition hover:bg-[#ECEEE9] disabled:opacity-50"
                  >
                    {isLocating ? 'Locating...' : 'Allow Location (Live Traffic)'}
                  </button>
                </div>

                <input
                  type="range"
                  min={15}
                  max={120}
                  step={1}
                  disabled={isWatching}
                  value={roadTravelMin}
                  onChange={(e) => {
                    setRoadTravelMin(Number(e.target.value));
                    setCommuteEstimate(null);
                  }}
                  className="w-full cursor-pointer"
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-sm font-semibold text-slate-700">Station Buffer</span>
                  <div className="flex items-center gap-1.5">
                    {[10, 15, 20, 30].map((val) => (
                      <button
                        key={val}
                        type="button"
                        disabled={isWatching}
                        onClick={() => setBoardingBufferMin(val)}
                        className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition ${
                          boardingBufferMin === val
                            ? 'bg-[#141E22] text-white'
                            : 'border border-[#E2E4E0] bg-white text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        {val}m
                      </button>
                    ))}
                  </div>
                </div>

                {commuteEstimate && (
                  <div className="pt-1">
                    <span
                      className={`inline-flex items-center rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${
                        commuteEstimate.traffic_aware
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-[#E2E4E0] bg-white text-slate-700'
                      }`}
                    >
                      {commuteEstimate.traffic_aware
                        ? `${commuteEstimate.distance_km} km · ${commuteEstimate.commute_minutes} min (Live Traffic)`
                        : `~${commuteEstimate.distance_km} km · ~${commuteEstimate.commute_minutes} min (Est. Fallback)`}
                    </span>
                  </div>
                )}
                {locationError && <p className="text-sm text-amber-800">{locationError}</p>}
              </div>

              {/* Calculated Trigger Station Preview (only when train + station entered) */}
              {triggerCalc && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-900">
                    Calculated Trigger Station
                  </div>
                  <div className="mt-1 text-xl font-bold text-slate-900">
                    {triggerCalc.trigger_station.name}{' '}
                    <span className="font-mono text-sm font-semibold text-amber-900">
                      ({triggerCalc.trigger_station.code})
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-amber-950">
                    {triggerCalc.rail_gap_min} min scheduled rail gap covers your{' '}
                    {triggerCalc.total_lead_min} min door-to-platform lead time.
                  </p>
                </div>
              )}

              {/* Looping Voice Alert Toggle */}
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                <div>
                  <div className="text-[15px] font-semibold text-slate-900">
                    Looping Voice Alert (until dismissed)
                  </div>
                  <div className="text-sm text-slate-700">
                    Repeats spoken wake-up &amp; chime cleanly after each announcement until
                    dismissed
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={loopingBoardingVoice}
                  onChange={(e) => setLoopingBoardingVoice(e.target.checked)}
                  className="h-4 w-4 rounded border-[#E2E4E0] text-slate-900"
                />
              </label>

              {watchError && <p className="text-sm font-medium text-amber-800">{watchError}</p>}

              {isWatching ? (
                <button
                  type="button"
                  onClick={stopWatchingSession}
                  className="w-full rounded-xl border border-[#141E22] bg-white px-5 py-3.5 text-base font-bold text-slate-900 transition hover:bg-[#ECEEE9]"
                >
                  Stop Watching
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartWatching}
                  className="w-full rounded-xl bg-[#141E22] px-5 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-[#233137]"
                >
                  Start Watching
                </button>
              )}
            </div>
          </section>

          {/* Boarding Right Panel: Clean Empty State or Live Watch Monitor */}
          <section className="rounded-2xl border border-[#E2E4E0] bg-white p-6 lg:col-span-7">
            {!showBoardingPanel || !boardingEvaluation || !boardingStopObj || !triggerCalc ? (
              <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D5CF] bg-[#F7F7F4]/70 p-8 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#E2E4E0] bg-white text-slate-900 shadow-sm">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="h-6 w-6"
                    aria-hidden="true"
                  >
                    <path d="M4 12h16" strokeLinecap="round" />
                    <circle cx="8" cy="12" r="2.2" fill="currentColor" />
                    <circle cx="17" cy="12" r="2.2" />
                  </svg>
                </div>
                <h2 className="mt-4 text-xl font-bold text-slate-900">Ready to track your train</h2>
                <p className="mt-2 max-w-md text-base leading-relaxed text-slate-700">
                  Enter your train number and station on the left to calculate your checkpoint and
                  start live tracking.
                </p>
                <div className="mt-6 grid w-full max-w-lg grid-cols-1 gap-3 text-left sm:grid-cols-3">
                  <div className="rounded-xl border border-[#E2E4E0] bg-white p-3.5">
                    <div className="font-mono text-xs font-bold text-slate-900">01</div>
                    <p className="mt-1 text-sm text-slate-700">
                      Type any 5-digit train number and click Lookup
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E2E4E0] bg-white p-3.5">
                    <div className="font-mono text-xs font-bold text-slate-900">02</div>
                    <p className="mt-1 text-sm text-slate-700">
                      Use live GPS traffic or set your commute minutes
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E2E4E0] bg-white p-3.5">
                    <div className="font-mono text-xs font-bold text-slate-900">03</div>
                    <p className="mt-1 text-sm text-slate-700">
                      Tap Start Watching for 60s polling &amp; voice wake-up
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        isWatching ? 'bg-emerald-600' : 'bg-slate-400'
                      }`}
                    />
                    <h2 className="text-lg font-bold text-slate-900">
                      {isWatching ? 'Active Watch — Polling Every 60s' : 'Checkpoint Calculated'}
                    </h2>
                  </div>
                  <LiveWeatherPill stationCode={boardingStopObj.code} />
                </div>

                <div
                  className={`rounded-xl border p-5 ${
                    boardingEvaluation.state === 'LEAVE_NOW'
                      ? 'border-rose-300 bg-rose-50/80'
                      : 'border-indigo-200 bg-indigo-50/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md border px-2.5 py-1 text-xs font-bold ${
                        boardingEvaluation.state === 'LEAVE_NOW'
                          ? 'border-rose-300 bg-rose-100 text-rose-900'
                          : 'border-indigo-200 bg-indigo-100 text-indigo-900'
                      }`}
                    >
                      {boardingEvaluation.state === 'LEAVE_NOW' ? 'Leave Now' : 'Safe to Sleep'}
                    </span>
                    <span
                      className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${getDataSourceStyle(
                        liveDataSource
                      )}`}
                      title={`Provider: ${liveProvider}`}
                    >
                      Source: {formatDataSourceLabel(liveDataSource)}
                    </span>
                    {lastPolledAt && (
                      <span className="text-sm text-slate-600">
                        Checked <span className="font-mono">{lastPolledAt}</span>
                      </span>
                    )}
                    {isWatching && (
                      <button
                        type="button"
                        disabled={isPollingNow}
                        onClick={() => executeLivePoll(activeTripId, 'boarding')}
                        className="ml-auto rounded-md border border-[#E2E4E0] bg-white px-3 py-1 text-xs font-semibold text-slate-900 hover:bg-[#ECEEE9] disabled:opacity-50"
                      >
                        {isPollingNow ? 'Polling...' : 'Poll Now'}
                      </button>
                    )}
                  </div>

                  <h3 className="mt-3 text-2xl font-bold text-slate-900 md:text-3xl">
                    {boardingEvaluation.state === 'LEAVE_NOW'
                      ? `Leave now for ${boardingStopObj.name}`
                      : `Safe to sleep — waiting for ${triggerCalc.trigger_station.name}`}
                  </h3>
                  <p className="mt-2 text-base leading-relaxed text-slate-700">
                    {boardingEvaluation.reason}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Current Station
                    </div>
                    <div className="mt-1 text-lg font-bold text-slate-900">
                      {currentStopObj?.name || 'Pending'}{' '}
                      {currentStopObj?.code && (
                        <span className="font-mono text-sm text-slate-600">
                          ({currentStopObj.code})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Reported Delay
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                      +{liveDelayMin} min
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Wake-Up Gate
                    </div>
                    <div className="mt-1 text-lg font-bold text-slate-900">
                      {triggerCalc.trigger_station.name}{' '}
                      <span className="font-mono text-sm text-slate-600">
                        ({triggerCalc.trigger_station.code})
                      </span>
                    </div>
                  </div>
                </div>

                {/* Route Progress Strip */}
                <div className="border-t border-[#E2E4E0] pt-4">
                  {(() => {
                    const currentIdx = activeStops.findIndex(
                      (s) => s.code === currentStopObj?.code
                    );
                    const triggerIdx = activeStops.findIndex(
                      (s) => s.code === triggerCalc.trigger_station.code
                    );
                    const boardingIdx = activeStops.findIndex(
                      (s) => s.code === boardingStopObj.code
                    );
                    let visibleStops = activeStops;
                    if (activeStops.length > 12) {
                      const anchorStart = Math.min(
                        currentIdx >= 0 ? currentIdx : boardingIdx,
                        triggerIdx >= 0 ? triggerIdx : boardingIdx
                      );
                      const start = Math.max(0, anchorStart - 2);
                      const end = Math.min(
                        activeStops.length,
                        Math.max(boardingIdx, currentIdx) + 2
                      );
                      visibleStops = activeStops.slice(start, Math.max(end, start + 6));
                    }

                    return (
                      <>
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            Route Checkpoint Progress
                          </span>
                          {liveRoute.length > 0 && (
                            <span className="text-xs font-medium text-slate-600">
                              Live route ({activeStops.length} stops
                              {visibleStops.length < activeStops.length
                                ? ` · showing ${visibleStops.length} around your sector`
                                : ''}
                              )
                            </span>
                          )}
                        </div>
                        <div className="overflow-x-auto pb-2">
                          <div className="flex min-w-[600px] items-start justify-between gap-2 pt-1">
                            {visibleStops.map((stop, idx) => {
                              const isCurrent = stop.code === currentStopObj?.code;
                              const isTrigger = stop.code === triggerCalc.trigger_station.code;
                              const isBoarding = stop.code === boardingStopObj.code;

                              return (
                                <div
                                  key={`${stop.code}-${idx}`}
                                  className="relative flex flex-1 flex-col items-center text-center"
                                >
                                  <div
                                    className={`flex h-8 w-8 items-center justify-center rounded-full border-2 font-mono text-[10px] font-bold ${
                                      isCurrent
                                        ? 'border-[#141E22] bg-[#141E22] text-white'
                                        : isTrigger
                                          ? 'border-amber-600 bg-amber-400 text-slate-900'
                                          : isBoarding
                                            ? 'border-indigo-700 bg-indigo-600 text-white'
                                            : 'border-[#D1D5CF] bg-[#F7F7F4] text-slate-600'
                                    }`}
                                  >
                                    {isCurrent ? 'TRN' : isTrigger ? 'TRG' : isBoarding ? 'BRD' : idx + 1}
                                  </div>
                                  <div className="mt-1.5 font-mono text-xs font-bold text-slate-900">
                                    {stop.code}
                                  </div>
                                  <div className="mt-0.5 max-w-[96px] text-sm font-medium leading-snug text-slate-600">
                                    {stop.name}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Mode 2: Connection Watch Form (Blank free-text inputs, NO boarding station input) */}
          <section className="space-y-5 rounded-2xl border border-[#E2E4E0] bg-white p-6 lg:col-span-5">
            <div className="border-b border-[#E2E4E0] pb-3.5">
              <h2 className="text-xl font-bold text-slate-900">Connection Watch Setup</h2>
              <p className="mt-1 text-[15px] leading-relaxed text-slate-700">
                Enter your two trains and interchange station to monitor your transfer buffer.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="app-conn-train1"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                >
                  Train 1 (Number or Name)
                </label>
                <div className="flex gap-2">
                  <input
                    id="app-conn-train1"
                    type="text"
                    disabled={isWatching}
                    value={connTrain1}
                    onChange={(e) => {
                      setConnTrain1(e.target.value);
                      setWatchError('');
                    }}
                    placeholder="e.g., 18478 Kalinga Utkal Express"
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    disabled={isLookingUp || isWatching || !connTrain1.trim()}
                    onClick={() => handleLookupTrain(connTrain1, 'connection')}
                    className="whitespace-nowrap rounded-xl border border-[#E2E4E0] bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-[#ECEEE9] disabled:opacity-50"
                  >
                    {isLookingUp ? 'Looking up...' : 'Lookup'}
                  </button>
                </div>
                {lookupNote && <p className="mt-1.5 text-sm text-slate-700">{lookupNote}</p>}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="app-conn-station"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                  >
                    Connection Station
                  </label>
                  <input
                    id="app-conn-station"
                    type="text"
                    list="fogwatch-all-stations"
                    disabled={isWatching}
                    value={connStation}
                    onChange={(e) => setConnStation(e.target.value)}
                    placeholder="e.g., Bilaspur Jn (BSP)"
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-conn-dest"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                  >
                    Final Destination
                  </label>
                  <input
                    id="app-conn-dest"
                    type="text"
                    list="fogwatch-all-stations"
                    disabled={isWatching}
                    value={connDestination}
                    onChange={(e) => setConnDestination(e.target.value)}
                    placeholder="e.g., Nagpur Jn (NGP)"
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="app-conn-train2"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                >
                  Planned Train 2 (Number or Name)
                </label>
                <input
                  id="app-conn-train2"
                  type="text"
                  disabled={isWatching}
                  value={connTrain2}
                  onChange={(e) => setConnTrain2(e.target.value)}
                  placeholder="e.g., 18239 Shivnath Express"
                  className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3.5 py-2.5 text-base font-medium text-slate-900 placeholder:text-slate-500 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="app-conn-arr"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                  >
                    Train 1 Sched Arrival
                  </label>
                  <input
                    id="app-conn-arr"
                    type="time"
                    disabled={isWatching}
                    value={connLeg1ArrStr}
                    onChange={(e) => setConnLeg1ArrStr(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2.5 font-mono text-sm font-semibold text-slate-900 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                  />
                </div>
                <div>
                  <label
                    htmlFor="app-conn-dep"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-700"
                  >
                    Train 2 Sched Departure
                  </label>
                  <input
                    id="app-conn-dep"
                    type="time"
                    disabled={isWatching}
                    value={connLeg2DepStr}
                    onChange={(e) => setConnLeg2DepStr(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] px-3 py-2.5 font-mono text-sm font-semibold text-slate-900 focus:border-slate-900 focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Station Buffer (minutes)
                  </span>
                  <span className="font-mono text-base font-bold text-slate-900">
                    {connBufferMin} min
                  </span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={60}
                  step={5}
                  disabled={isWatching}
                  value={connBufferMin}
                  onChange={(e) => setConnBufferMin(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                <div>
                  <div className="text-[15px] font-semibold text-slate-900">
                    Voice Alert (announce risk &amp; next train)
                  </div>
                  <div className="text-sm text-slate-700">
                    Loops spoken risk warning &amp; next available train option until dismissed
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={connVoiceEnabled}
                  onChange={(e) => setConnVoiceEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-[#E2E4E0] text-slate-900"
                />
              </label>

              {watchError && <p className="text-sm font-medium text-amber-800">{watchError}</p>}

              {isWatching ? (
                <button
                  type="button"
                  onClick={stopWatchingSession}
                  className="w-full rounded-xl border border-[#141E22] bg-white px-5 py-3.5 text-base font-bold text-slate-900 transition hover:bg-[#ECEEE9]"
                >
                  Stop Watching
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartWatching}
                  className="w-full rounded-xl bg-[#141E22] px-5 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-[#233137]"
                >
                  Start Watching
                </button>
              )}
            </div>
          </section>

          {/* Connection Right Panel: Empty State or Live Transfer Status */}
          <section className="rounded-2xl border border-[#E2E4E0] bg-white p-6 lg:col-span-7">
            {!showConnectionPanel || !connectionEvaluation ? (
              <div className="flex h-full min-h-[380px] flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D5CF] bg-[#F7F7F4]/70 p-8 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#E2E4E0] bg-white text-slate-900 shadow-sm">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="h-6 w-6"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <h2 className="mt-4 text-xl font-bold text-slate-900">
                  Ready to guard your connection
                </h2>
                <p className="mt-2 max-w-md text-base leading-relaxed text-slate-700">
                  Enter Train 1, your connection station, planned Train 2, and final destination on
                  the left to evaluate transfer risk and start live tracking.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E4E0] pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        isWatching ? 'bg-emerald-600' : 'bg-slate-400'
                      }`}
                    />
                    <h2 className="text-lg font-bold text-slate-900">
                      {isWatching
                        ? 'Active Connection Watch — Polling Every 60s'
                        : 'Connection Evaluation'}
                    </h2>
                  </div>
                  {connWeatherCode && <LiveWeatherPill stationCode={connWeatherCode} />}
                </div>

                <div
                  className={`rounded-xl border p-5 ${
                    connectionEvaluation.state === 'AT_RISK'
                      ? 'border-rose-300 bg-rose-50/80'
                      : connectionEvaluation.state === 'WATCH'
                        ? 'border-amber-300 bg-amber-50/80'
                        : 'border-emerald-200 bg-emerald-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md border px-2.5 py-1 text-xs font-bold ${
                        connectionEvaluation.state === 'AT_RISK'
                          ? 'border-rose-300 bg-rose-100 text-rose-900'
                          : connectionEvaluation.state === 'WATCH'
                            ? 'border-amber-300 bg-amber-100 text-amber-900'
                            : 'border-emerald-300 bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {connectionEvaluation.state === 'AT_RISK'
                        ? 'AT RISK / MISSED'
                        : connectionEvaluation.state === 'WATCH'
                          ? 'TIGHT BUFFER / WATCH'
                          : 'SAFE'}
                    </span>
                    <span
                      className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${getDataSourceStyle(
                        liveDataSource
                      )}`}
                      title={`Provider: ${liveProvider}`}
                    >
                      Source: {formatDataSourceLabel(liveDataSource)}
                    </span>
                    {lastPolledAt && (
                      <span className="text-sm text-slate-600">
                        Checked <span className="font-mono">{lastPolledAt}</span>
                      </span>
                    )}
                    {isWatching && (
                      <button
                        type="button"
                        disabled={isPollingNow}
                        onClick={() => executeLivePoll(activeTripId, 'connection')}
                        className="ml-auto rounded-md border border-[#E2E4E0] bg-white px-3 py-1 text-xs font-semibold text-slate-900 hover:bg-[#ECEEE9] disabled:opacity-50"
                      >
                        {isPollingNow ? 'Polling...' : 'Poll Now'}
                      </button>
                    )}
                  </div>

                  <h3 className="mt-3 text-2xl font-bold text-slate-900 md:text-3xl">
                    {connectionEvaluation.state === 'AT_RISK'
                      ? `Connection at ${connStation} is AT RISK`
                      : `Transfer at ${connStation} is SAFE (+${connectionEvaluation.effective_buffer_min} min spare)`}
                  </h3>
                  <p className="mt-2 text-base leading-relaxed text-slate-700">
                    {connectionEvaluation.reason}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Train 1 Predicted ETA
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                      {minutesToTimeStr(parsedConnLeg1Arr + liveDelayMin)}
                    </div>
                    <div className="mt-0.5 text-sm text-slate-700">+{liveDelayMin} min delay</div>
                  </div>

                  <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Train 2 Departure
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                      {minutesToTimeStr(parsedConnLeg2DepRaw)}
                    </div>
                    <div className="mt-0.5 text-sm text-slate-700">
                      {connBufferMin} min station buffer
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                      Effective Margin
                    </div>
                    <div
                      className={`mt-1 font-mono text-lg font-bold ${
                        connectionEvaluation.effective_buffer_min < 0
                          ? 'text-rose-700'
                          : 'text-emerald-800'
                      }`}
                    >
                      {connectionEvaluation.effective_buffer_min >= 0
                        ? `+${connectionEvaluation.effective_buffer_min} min`
                        : `${connectionEvaluation.effective_buffer_min} min`}
                    </div>
                    <div className="mt-0.5 text-sm text-slate-700">To {connDestination}</div>
                  </div>
                </div>

                {connectionEvaluation.state === 'AT_RISK' && (
                  <div className="border-t border-[#E2E4E0] pt-5">
                    <h4 className="text-base font-bold text-slate-900">
                      Next Available Train ({connStation} → {connDestination})
                    </h4>
                    <p className="mt-1 text-sm text-slate-700">
                      Viable onward departures after your arrival + {connBufferMin} min transfer
                      buffer
                    </p>

                    {connectionEvaluation.fallbacks.length === 0 ? (
                      <p className="mt-3 text-[15px] text-slate-700">
                        No later departures found in current schedule window.
                      </p>
                    ) : (
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {connectionEvaluation.fallbacks.map((train, idx) => (
                          <div
                            key={train.train_number}
                            className="flex items-center justify-between rounded-xl border border-[#E2E4E0] bg-[#F7F7F4] p-4"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-800">
                                  Option {idx + 1}
                                </span>
                                <span className="font-mono text-sm font-bold text-slate-900">
                                  {train.train_number}
                                </span>
                              </div>
                              <div className="mt-1 text-[15px] font-semibold text-slate-900">
                                {train.train_name}
                              </div>
                              <div className="font-mono text-xs text-slate-600">
                                {train.origin} → {train.destination}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-lg font-bold text-emerald-800">
                                {train.dep_time}
                              </div>
                              <div className="text-sm text-slate-700">+{train.wait_min}m margin</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
