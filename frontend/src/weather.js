const STATION_COORDINATES = {
  // Hijli / Kharagpur corridor
  HIJ: { lat: 22.3149, lon: 87.3105, label: 'Hijli / Kharagpur' },
  KGP: { lat: 22.3149, lon: 87.3105, label: 'Hijli / Kharagpur' },
  BCK: { lat: 22.3149, lon: 87.3105, label: 'Kharagpur Belt' },
  BLDA: { lat: 22.3149, lon: 87.3105, label: 'Hijli Belt' },
  BLS: { lat: 21.4942, lon: 86.9317, label: 'Balasore' },
  PKU: { lat: 22.3965, lon: 87.7418, label: 'Panskura' },
  MCA: { lat: 22.4119, lon: 87.8617, label: 'Mecheda' },
  BZN: { lat: 22.4671, lon: 87.9693, label: 'Bagnan' },
  ULB: { lat: 22.4706, lon: 88.1066, label: 'Uluberia' },
  SRC: { lat: 22.5839, lon: 88.2836, label: 'Howrah / Santragachi' },
  HWH: { lat: 22.5839, lon: 88.3426, label: 'Howrah' },

  // Bilaspur - Nagpur & Kalinga Utkal stations
  GTS: { lat: 22.5878, lon: 86.4767, label: 'Ghatsila' },
  TATA: { lat: 22.772, lon: 86.1973, label: 'Tatanagar' },
  CKP: { lat: 22.6774, lon: 85.6299, label: 'Chakradharpur' },
  ROU: { lat: 22.2282, lon: 84.8633, label: 'Rourkela' },
  JSG: { lat: 21.8554, lon: 84.0062, label: 'Jharsuguda' },
  RIG: { lat: 21.8974, lon: 83.395, label: 'Raigarh' },
  BSP: { lat: 22.0797, lon: 82.1409, label: 'Bilaspur' },
  BYT: { lat: 21.7376, lon: 81.9436, label: 'Bhatapara' },
  R: { lat: 21.2567, lon: 81.6296, label: 'Raipur' },
  DURG: { lat: 21.1904, lon: 81.2849, label: 'Durg' },
  RJN: { lat: 21.0972, lon: 81.0282, label: 'Rajnandgaon' },
  G: { lat: 21.4624, lon: 80.1961, label: 'Gondia' },
  BRD: { lat: 21.2581, lon: 79.647, label: 'Bhandara Road' },
  NGP: { lat: 21.1458, lon: 79.0882, label: 'Nagpur' },

  // North <-> Northeast fog corridors (12424 / 12505)
  ANVT: { lat: 28.6469, lon: 77.316, label: 'Anand Vihar Terminal' },
  PRYJ: { lat: 25.4448, lon: 81.8327, label: 'Prayagraj' },
  DDU: { lat: 25.2809, lon: 83.1194, label: 'Pt DD Upadhyaya Jn' },
  PPTA: { lat: 25.6275, lon: 85.0762, label: 'Patliputra' },
  BJU: { lat: 25.4721, lon: 85.9906, label: 'Barauni' },
  KIR: { lat: 25.5439, lon: 87.5719, label: 'Katihar' },
  NJP: { lat: 26.6836, lon: 88.4426, label: 'New Jalpaiguri' },
  NBQ: { lat: 26.473, lon: 90.5382, label: 'New Bongaigaon' },
  KYQ: { lat: 26.1665, lon: 91.7014, label: 'Kamakhya' },
  GHY: { lat: 26.1818, lon: 91.7511, label: 'Guwahati' },
  DBRG: { lat: 27.4728, lon: 94.912, label: 'Dibrugarh' },

  // Delhi / North India fog corridor
  NDLS: { lat: 28.6419, lon: 77.2193, label: 'New Delhi' },
  GZB: { lat: 28.6692, lon: 77.4538, label: 'Ghaziabad' },
  KRJ: { lat: 28.2528, lon: 77.8545, label: 'Khurja' },
  ALJN: { lat: 27.8974, lon: 78.088, label: 'Aligarh' },
  TDL: { lat: 27.2185, lon: 78.2347, label: 'Tundla' },
  ETW: { lat: 26.7769, lon: 79.0215, label: 'Etawah' },
  CNB: { lat: 26.4545, lon: 80.3508, label: 'Kanpur' },
  SNP: { lat: 28.9931, lon: 77.0151, label: 'Sonipat' },
  PNP: { lat: 29.3909, lon: 76.9635, label: 'Panipat' },
  KUN: { lat: 29.6857, lon: 76.9905, label: 'Karnal' },
  ANDI: { lat: 28.7166, lon: 77.1704, label: 'Adarsh Nagar Delhi' },
  KGA: { lat: 25.7746, lon: 81.1165, label: 'Khaga' },
  FTP: { lat: 25.9288, lon: 80.8127, label: 'Fatehpur' },
  UMB: { lat: 30.3372, lon: 76.8378, label: 'Ambala Cantt' },
};

function describeWeatherCode(code) {
  if (code === 45 || code === 48) return 'Fog';
  if (code === 0) return 'Clear';
  if (code >= 1 && code <= 3) return 'Cloudy';
  if (code >= 51 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 99) return 'Showers';
  return 'Haze';
}

export function getStationCoordinates(stationCode) {
  return STATION_COORDINATES[stationCode] || STATION_COORDINATES.HIJ;
}

/**
 * Fetch real-time temperature and visibility from Open-Meteo (no API key).
 * Never fabricates data: returns { ok: false } when offline or unreachable.
 */
export async function fetchStationWeather(stationCode, signal) {
  const coords = getStationCoordinates(stationCode);
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${coords.lat}&longitude=${coords.lon}` +
    `&current=temperature_2m,visibility,weather_code`;

  try {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      return { ok: false, stationLabel: coords.label };
    }
    const data = await response.json();
    const current = data?.current;
    if (
      !current ||
      typeof current.temperature_2m !== 'number' ||
      typeof current.visibility !== 'number'
    ) {
      return { ok: false, stationLabel: coords.label };
    }

    const tempC = Math.round(current.temperature_2m);
    const visibilityKm = (current.visibility / 1000).toFixed(1);
    const condition = describeWeatherCode(current.weather_code);

    return {
      ok: true,
      stationLabel: coords.label,
      tempC,
      visibilityKm,
      weatherCode: current.weather_code,
      condition,
      summary: `${tempC}°C · ${visibilityKm} km visibility`,
    };
  } catch {
    return { ok: false, stationLabel: coords.label };
  }
}
