import {
  degreesLat,
  degreesLong,
  eciToGeodetic,
  gstime,
  json2satrec,
  propagate,
} from "satellite.js";

export type SatelliteStatus = "Nominal" | "Relay" | "Watch";

export type TrackedSatellite = {
  id: string;
  name: string;
  noradCatId: number;
  group: string;
  status: SatelliteStatus;
  epoch: string;
  latitude: number;
  longitude: number;
  altitudeKm: number;
  velocityKps: number;
  headingDeg: number;
  inclinationDeg: number;
  periodMinutes: number;
  footprintKm: number;
  track: [number, number][];
};

export type SatelliteSnapshot = {
  generatedAt: string;
  source: "live" | "fallback";
  satellites: TrackedSatellite[];
  stations: string[];
};

type CelestrakRecord = {
  OBJECT_NAME: string;
  OBJECT_ID: string;
  EPOCH: string;
  MEAN_MOTION: number;
  ECCENTRICITY: number;
  INCLINATION: number;
  RA_OF_ASC_NODE: number;
  ARG_OF_PERICENTER: number;
  MEAN_ANOMALY: number;
  EPHEMERIS_TYPE: number;
  CLASSIFICATION_TYPE: string;
  NORAD_CAT_ID: number;
  ELEMENT_SET_NO: number;
  REV_AT_EPOCH?: number;
  BSTAR: number;
  MEAN_MOTION_DOT: number;
  MEAN_MOTION_DDOT: number;
};

const EARTH_RADIUS_KM = 6371;

const TRACKED_TARGETS = [
  {
    group: "stations",
    name: "ISS (ZARYA)",
    label: "Crew tracking and orbit operations",
  },
  {
    group: "stations",
    name: "CSS (TIANHE)",
    label: "Low Earth orbit station relay",
  },
  {
    group: "weather",
    name: "NOAA 21 (JPSS-2)",
    label: "Polar weather observation pass",
  },
  {
    group: "weather",
    name: "GOES 19",
    label: "Geostationary weather relay",
  },
  {
    group: "weather",
    name: "INSAT-3DS",
    label: "Indian Ocean weather watch",
  },
  {
    group: "weather",
    name: "HIMAWARI-9",
    label: "Asia-Pacific cloud imaging",
  },
] as const;

const GROUND_STATIONS = [
  "Bengaluru GS  |  Regional relay window",
  "Kiruna GS  |  Polar downlink corridor",
  "Canary GS  |  Atlantic handoff path",
  "Perth GS  |  Southern hemisphere uplink",
];

const fallbackSnapshot: SatelliteSnapshot = {
  generatedAt: "2026-03-31T00:00:00.000Z",
  source: "fallback",
  satellites: [
    {
      id: "25544",
      name: "ISS (ZARYA)",
      noradCatId: 25544,
      group: "stations",
      status: "Nominal",
      epoch: "2026-03-31T00:00:00.000Z",
      latitude: 18.4,
      longitude: 74.6,
      altitudeKm: 418,
      velocityKps: 7.66,
      headingDeg: 63,
      inclinationDeg: 51.6,
      periodMinutes: 92.9,
      footprintKm: 2294,
      track: [
        [18.4, 74.6],
        [26.5, 89.2],
        [34.3, 103.7],
        [40.8, 118.1],
      ],
    },
    {
      id: "41866",
      name: "GOES 16/19 Relay",
      noradCatId: 41866,
      group: "weather",
      status: "Relay",
      epoch: "2026-03-31T00:00:00.000Z",
      latitude: 0.1,
      longitude: -75.2,
      altitudeKm: 35786,
      velocityKps: 3.07,
      headingDeg: 90,
      inclinationDeg: 0.1,
      periodMinutes: 1436.1,
      footprintKm: 41672,
      track: [
        [0.1, -75.2],
        [0.2, -75.1],
        [0.1, -75.0],
        [0.0, -74.9],
      ],
    },
  ],
  stations: GROUND_STATIONS,
};

async function fetchGroup(group: string) {
  const response = await fetch(
    `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`,
    {
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(`CelesTrak ${group} request failed with ${response.status}`);
  }

  return (await response.json()) as CelestrakRecord[];
}

function toDegrees(value: number) {
  return Number(value.toFixed(2));
}

function toKilometers(value: number) {
  return Number(value.toFixed(1));
}

function velocityMagnitude(vector: { x: number; y: number; z: number }) {
  return Math.sqrt(vector.x ** 2 + vector.y ** 2 + vector.z ** 2);
}

function normalizeLongitude(longitude: number) {
  if (longitude > 180) {
    return longitude - 360;
  }

  if (longitude < -180) {
    return longitude + 360;
  }

  return longitude;
}

function bearingBetween(
  [startLat, startLon]: [number, number],
  [endLat, endLon]: [number, number],
) {
  const startLatRad = (startLat * Math.PI) / 180;
  const endLatRad = (endLat * Math.PI) / 180;
  const deltaLon = ((endLon - startLon) * Math.PI) / 180;

  const y = Math.sin(deltaLon) * Math.cos(endLatRad);
  const x =
    Math.cos(startLatRad) * Math.sin(endLatRad) -
    Math.sin(startLatRad) * Math.cos(endLatRad) * Math.cos(deltaLon);

  return Math.round((((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360);
}

function computeTrack(record: CelestrakRecord, now: Date) {
  const satrec = json2satrec(record);

  return Array.from({ length: 18 }, (_, index) => {
    const sampleTime = new Date(now.getTime() + index * 5 * 60 * 1000);
    const sample = propagate(satrec, sampleTime);

    if (!sample.position) {
      return null;
    }

    const sampleGmst = gstime(sampleTime);
    const sampleGeo = eciToGeodetic(sample.position, sampleGmst);

    return [
      toDegrees(degreesLat(sampleGeo.latitude)),
      toDegrees(normalizeLongitude(degreesLong(sampleGeo.longitude))),
    ] as [number, number];
  }).filter((point): point is [number, number] => point !== null);
}

function deriveStatus(record: CelestrakRecord, altitudeKm: number, ageHours: number) {
  if (ageHours > 36) {
    return "Watch";
  }

  if (altitudeKm > 10000 || record.MEAN_MOTION < 2) {
    return "Relay";
  }

  return "Nominal";
}

function toTrackedSatellite(
  record: CelestrakRecord,
  group: string,
  now: Date,
): TrackedSatellite | null {
  const satrec = json2satrec(record);
  const positionAndVelocity = propagate(satrec, now);

  if (!positionAndVelocity.position || !positionAndVelocity.velocity) {
    return null;
  }

  const gmst = gstime(now);
  const geodetic = eciToGeodetic(positionAndVelocity.position, gmst);
  const latitude = toDegrees(degreesLat(geodetic.latitude));
  const longitude = toDegrees(normalizeLongitude(degreesLong(geodetic.longitude)));
  const altitudeKm = toKilometers(geodetic.height);
  const velocityKps = Number(velocityMagnitude(positionAndVelocity.velocity).toFixed(2));
  const periodMinutes = Number((1440 / Number(record.MEAN_MOTION)).toFixed(1));
  const footprintKm = Math.round(
    Math.sqrt((EARTH_RADIUS_KM + altitudeKm) ** 2 - EARTH_RADIUS_KM ** 2),
  );
  const track = computeTrack(record, now);
  const headingDeg =
    track.length > 1 ? bearingBetween(track[0], track[1]) : Math.round(record.RA_OF_ASC_NODE);
  const ageHours =
    (now.getTime() - new Date(record.EPOCH).getTime()) / (1000 * 60 * 60);

  return {
    id: String(record.NORAD_CAT_ID),
    name: record.OBJECT_NAME,
    noradCatId: Number(record.NORAD_CAT_ID),
    group,
    status: deriveStatus(record, altitudeKm, ageHours),
    epoch: record.EPOCH,
    latitude,
    longitude,
    altitudeKm,
    velocityKps,
    headingDeg,
    inclinationDeg: Number(Number(record.INCLINATION).toFixed(2)),
    periodMinutes,
    footprintKm,
    track,
  };
}

export async function getSatelliteSnapshot(): Promise<SatelliteSnapshot> {
  try {
    const groups = [...new Set(TRACKED_TARGETS.map((target) => target.group))];
    const responses = await Promise.all(groups.map((group) => fetchGroup(group)));
    const groupedRecords = new Map<string, CelestrakRecord[]>();

    responses.forEach((records, index) => {
      groupedRecords.set(groups[index], records);
    });

    const now = new Date();
    const satellites = TRACKED_TARGETS.map((target) => {
      const record = groupedRecords
        .get(target.group)
        ?.find((candidate) => candidate.OBJECT_NAME === target.name);

      if (!record) {
        return null;
      }

      return toTrackedSatellite(record, target.group, now);
    }).filter((satellite): satellite is TrackedSatellite => satellite !== null);

    if (satellites.length === 0) {
      return fallbackSnapshot;
    }

    return {
      generatedAt: now.toISOString(),
      source: "live",
      satellites,
      stations: GROUND_STATIONS,
    };
  } catch {
    return fallbackSnapshot;
  }
}
