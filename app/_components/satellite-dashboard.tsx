"use client";

import dynamic from "next/dynamic";
import { startTransition, useDeferredValue, useEffect, useMemo, useState } from "react";

import type { SatelliteSnapshot, TrackedSatellite } from "@/lib/satellite-data";

const SatelliteWorldMap = dynamic(
  () =>
    import("./satellite-world-map").then((module) => ({
      default: module.SatelliteWorldMap,
    })),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full min-h-[24rem] items-center justify-center rounded-[1.5rem] bg-[radial-gradient(circle_at_top,rgba(87,227,255,0.14),rgba(3,10,20,0.88))] text-sm text-slate-300">
        Loading live map layer...
      </div>
    ),
  },
);

const REFRESH_INTERVAL_MS = 20000;

const fallbackSnapshot: SatelliteSnapshot = {
  generatedAt: "2026-03-31T00:00:00.000Z",
  source: "fallback",
  satellites: [],
  stations: [
    "Bengaluru GS  |  Regional relay window",
    "Kiruna GS  |  Polar downlink corridor",
    "Canary GS  |  Atlantic handoff path",
    "Perth GS  |  Southern hemisphere uplink",
  ],
};

function formatCoordinate(value: number, positive: string, negative: string) {
  const direction = value >= 0 ? positive : negative;
  return `${Math.abs(value).toFixed(2)} deg ${direction}`;
}

function formatRelativeTime(isoTimestamp: string) {
  const diffMs = Date.now() - new Date(isoTimestamp).getTime();
  const seconds = Math.max(0, Math.round(diffMs / 1000));

  if (seconds < 60) {
    return `${seconds}s ago`;
  }

  const minutes = Math.round(seconds / 60);
  return `${minutes}m ago`;
}

function buildFeed(satellites: TrackedSatellite[]) {
  return satellites.slice(0, 5).map((satellite) => ({
    id: satellite.id,
    at: new Date().toISOString().slice(11, 19),
    label:
      satellite.status === "Relay"
        ? "Relay holding"
        : satellite.status === "Watch"
          ? "Review window"
          : "Tracking nominal",
    detail: `${satellite.name} at ${Math.round(satellite.altitudeKm)} km, heading ${satellite.headingDeg} deg, footprint ${satellite.footprintKm.toLocaleString()} km.`,
  }));
}

export default function SatelliteDashboard() {
  const [snapshot, setSnapshot] = useState<SatelliteSnapshot>(fallbackSnapshot);
  const [activeId, setActiveId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fleet = snapshot.satellites;

  useEffect(() => {
    let mounted = true;

    async function loadSnapshot() {
      try {
        const response = await fetch("/api/satellites", { cache: "no-store" });

        if (!response.ok) {
          throw new Error(`Telemetry request failed with ${response.status}`);
        }

        const nextSnapshot = (await response.json()) as SatelliteSnapshot;

        if (!mounted) {
          return;
        }

        startTransition(() => {
          setSnapshot(nextSnapshot);
          setActiveId((current) =>
            current && nextSnapshot.satellites.some((satellite) => satellite.id === current)
              ? current
              : nextSnapshot.satellites[0]?.id ?? "",
          );
          setError(
            nextSnapshot.source === "fallback"
              ? "Live CelesTrak telemetry is unavailable. Showing fallback data."
              : null,
          );
          setIsLoading(false);
        });
      } catch (fetchError) {
        if (!mounted) {
          return;
        }

        setError(
          fetchError instanceof Error
            ? fetchError.message
            : "Unable to load telemetry.",
        );
        setIsLoading(false);
      }
    }

    void loadSnapshot();
    const interval = window.setInterval(() => {
      void loadSnapshot();
    }, REFRESH_INTERVAL_MS);

    return () => {
      mounted = false;
      window.clearInterval(interval);
    };
  }, []);

  const activeSatellite =
    fleet.find((satellite) => satellite.id === activeId) ?? fleet[0] ?? null;
  const deferredSatellite = useDeferredValue(activeSatellite);
  const feed = useMemo(() => buildFeed(fleet), [fleet]);
  const averageAltitude = useMemo(() => {
    if (fleet.length === 0) {
      return "0";
    }

    return Math.round(
      fleet.reduce((total, satellite) => total + satellite.altitudeKm, 0) / fleet.length,
    ).toLocaleString();
  }, [fleet]);
  const aggregateVelocity = useMemo(() => {
    if (fleet.length === 0) {
      return "0.00";
    }

    return fleet
      .reduce((total, satellite) => total + satellite.velocityKps, 0)
      .toFixed(2);
  }, [fleet]);
  const relayCount = useMemo(
    () => fleet.filter((satellite) => satellite.status === "Relay").length,
    [fleet],
  );

  return (
    <section className="relative isolate overflow-hidden">
      <div className="pointer-events-none absolute inset-0 opacity-60">
        <div className="grid-overlay h-full w-full" />
      </div>

      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        <header className="dashboard-panel relative overflow-hidden rounded-[2rem] p-6 sm:p-8">
          <div className="absolute inset-y-0 right-0 w-1/2 bg-[radial-gradient(circle_at_top,rgba(87,227,255,0.22),transparent_48%)]" />
          <div className="relative grid gap-8 lg:grid-cols-[1.35fr_0.95fr]">
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-3 text-xs uppercase tracking-[0.38em] text-sky-200/70">
                <span className="rounded-full border border-white/10 px-3 py-1">Satellite</span>
                <span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-3 py-1 text-emerald-100">
                  Real telemetry online
                </span>
              </div>

              <div className="space-y-4">
                <h1 className="max-w-3xl text-4xl font-semibold tracking-[-0.05em] text-white sm:text-6xl">
                  Track live orbital assets on a global mission-control map.
                </h1>
                <p className="max-w-2xl text-base leading-7 text-slate-300 sm:text-lg">
                  Satellite now polls live orbital elements, propagates them to the current
                  moment, and renders real positions for crewed platforms and weather assets.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <MetricCard
                  label="Tracked Assets"
                  value={String(fleet.length).padStart(2, "0")}
                  detail="Curated live satellites across station and weather groups"
                />
                <MetricCard
                  label="Avg Altitude"
                  value={`${averageAltitude} km`}
                  detail="Mean propagated altitude across the monitored fleet"
                />
                <MetricCard
                  label="Velocity Sum"
                  value={`${aggregateVelocity} km/s`}
                  detail={`${relayCount} relay-class spacecraft in the current view`}
                />
              </div>
            </div>

            <div className="dashboard-panel rounded-[1.75rem] p-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.3em] text-sky-200/70">
                    Active vehicle
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold text-white">
                    {deferredSatellite?.name ?? "Awaiting telemetry"}
                  </h2>
                </div>
                {deferredSatellite ? <StatusPill status={deferredSatellite.status} /> : null}
              </div>

              <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                <TelemetryStat
                  label="Latitude"
                  value={
                    deferredSatellite
                      ? formatCoordinate(deferredSatellite.latitude, "N", "S")
                      : "--"
                  }
                />
                <TelemetryStat
                  label="Longitude"
                  value={
                    deferredSatellite
                      ? formatCoordinate(deferredSatellite.longitude, "E", "W")
                      : "--"
                  }
                />
                <TelemetryStat
                  label="Altitude"
                  value={
                    deferredSatellite ? `${deferredSatellite.altitudeKm} km` : "--"
                  }
                />
                <TelemetryStat
                  label="Velocity"
                  value={
                    deferredSatellite ? `${deferredSatellite.velocityKps} km/s` : "--"
                  }
                />
                <TelemetryStat
                  label="Inclination"
                  value={
                    deferredSatellite ? `${deferredSatellite.inclinationDeg} deg` : "--"
                  }
                />
                <TelemetryStat
                  label="Period"
                  value={
                    deferredSatellite ? `${deferredSatellite.periodMinutes} min` : "--"
                  }
                />
              </dl>

              <div className="mt-5 rounded-[1.25rem] border border-white/8 bg-white/4 p-4">
                <p className="font-mono text-xs uppercase tracking-[0.26em] text-sky-200/70">
                  Snapshot state
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-300">
                  {isLoading
                    ? "Loading telemetry..."
                    : `Updated ${formatRelativeTime(snapshot.generatedAt)} from ${snapshot.source === "live" ? "CelesTrak live data" : "fallback telemetry"}.`}
                </p>
                {error ? <p className="mt-2 text-sm text-amber-200">{error}</p> : null}
              </div>
            </div>
          </div>
        </header>

        <div className="mt-6 grid flex-1 gap-6 lg:grid-cols-[1.35fr_0.95fr]">
          <section className="dashboard-panel rounded-[2rem] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.34em] text-sky-200/70">
                  Orbital overview
                </p>
                <h2 className="mt-2 text-2xl font-semibold text-white">
                  Live world map
                </h2>
              </div>
              <p className="rounded-full border border-white/10 px-3 py-1 font-mono text-xs text-slate-300">
                Polling every 20s
              </p>
            </div>

            <div className="mt-6 grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
              <div className="dashboard-panel relative overflow-hidden rounded-[1.75rem] p-4">
                <div className="leaflet-shell relative min-h-[24rem] overflow-hidden rounded-[1.5rem] border border-white/8">
                  <SatelliteWorldMap
                    activeId={activeSatellite?.id ?? ""}
                    onSelect={setActiveId}
                    satellites={fleet}
                  />
                </div>
              </div>

              <div className="space-y-4">
                {fleet.map((satellite) => (
                  <button
                    key={satellite.id}
                    type="button"
                    onClick={() => setActiveId(satellite.id)}
                    className={`dashboard-panel w-full rounded-[1.5rem] p-4 text-left transition-transform hover:-translate-y-0.5 ${
                      satellite.id === activeSatellite?.id
                        ? "border-emerald-300/35 bg-emerald-300/8"
                        : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-mono text-xs uppercase tracking-[0.28em] text-sky-200/70">
                          NORAD {satellite.noradCatId}
                        </p>
                        <h3 className="mt-2 text-lg font-semibold text-white">{satellite.name}</h3>
                      </div>
                      <StatusPill status={satellite.status} />
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-3 text-sm text-slate-300">
                      <MiniStat label="Lat" value={satellite.latitude.toFixed(2)} />
                      <MiniStat label="Lon" value={satellite.longitude.toFixed(2)} />
                      <MiniStat label="Track" value={`${satellite.periodMinutes}m`} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <aside className="grid gap-6">
            <section className="dashboard-panel rounded-[2rem] p-5 sm:p-6">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.32em] text-sky-200/70">
                    Tracking feed
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold text-white">Live events</h2>
                </div>
                <span className="rounded-full bg-emerald-300/10 px-3 py-1 font-mono text-xs text-emerald-100">
                  {snapshot.source === "live" ? "Live source" : "Fallback source"}
                </span>
              </div>

              <div className="mt-5 space-y-3">
                {feed.map((event) => (
                  <article
                    key={event.id}
                    className="rounded-[1.35rem] border border-white/8 bg-white/4 p-4"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <h3 className="text-sm font-medium text-white">{event.label}</h3>
                      <span className="font-mono text-xs text-sky-200/70">{event.at} UTC</span>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-300">{event.detail}</p>
                  </article>
                ))}
                {feed.length === 0 ? (
                  <article className="rounded-[1.35rem] border border-white/8 bg-white/4 p-4 text-sm text-slate-300">
                    Telemetry events will appear after the first successful snapshot.
                  </article>
                ) : null}
              </div>
            </section>

            <section className="dashboard-panel rounded-[2rem] p-5 sm:p-6">
              <p className="font-mono text-xs uppercase tracking-[0.32em] text-sky-200/70">
                Ground stations
              </p>
              <h2 className="mt-2 text-2xl font-semibold text-white">Relay chain</h2>

              <div className="mt-5 space-y-3">
                {snapshot.stations.map((station) => (
                  <div
                    key={station}
                    className="rounded-[1.25rem] border border-white/8 px-4 py-3 font-mono text-xs uppercase tracking-[0.18em] text-slate-300"
                  >
                    {station}
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </section>
  );
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="rounded-[1.5rem] border border-white/10 bg-white/5 p-4 backdrop-blur-sm">
      <p className="font-mono text-xs uppercase tracking-[0.28em] text-sky-200/70">{label}</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-[-0.05em] text-white">{value}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-300">{detail}</p>
    </article>
  );
}

function TelemetryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.25rem] border border-white/8 bg-white/4 p-4">
      <dt className="font-mono text-xs uppercase tracking-[0.26em] text-sky-200/70">{label}</dt>
      <dd className="mt-2 text-base text-white">{value}</dd>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-sky-200/60">{label}</p>
      <p className="mt-1 text-sm text-white">{value}</p>
    </div>
  );
}

function StatusPill({ status }: { status: TrackedSatellite["status"] }) {
  const styles = {
    Nominal: "border-emerald-300/30 bg-emerald-300/10 text-emerald-100",
    Relay: "border-amber-300/30 bg-amber-300/10 text-amber-100",
    Watch: "border-rose-300/30 bg-rose-300/10 text-rose-100",
  }[status];

  return (
    <span
      className={`rounded-full border px-3 py-1 font-mono text-xs uppercase tracking-[0.22em] ${styles}`}
    >
      {status}
    </span>
  );
}
