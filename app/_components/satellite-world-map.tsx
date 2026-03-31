"use client";

import { Circle, MapContainer, Polyline, TileLayer } from "react-leaflet";

import type { TrackedSatellite } from "@/lib/satellite-data";

type SatelliteWorldMapProps = {
  activeId: string;
  onSelect: (id: string) => void;
  satellites: TrackedSatellite[];
};

export function SatelliteWorldMap({
  activeId,
  onSelect,
  satellites,
}: SatelliteWorldMapProps) {
  return (
    <MapContainer
      center={[18, 0]}
      zoom={2}
      minZoom={2}
      scrollWheelZoom={false}
      zoomControl={false}
      className="h-full w-full"
      worldCopyJump
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {satellites.map((satellite) => {
        const active = satellite.id === activeId;
        const color =
          satellite.status === "Relay"
            ? "#f59e0b"
            : satellite.status === "Watch"
              ? "#fb7185"
              : "#57e3ff";

        return (
          <Circle
            key={satellite.id}
            center={[satellite.latitude, satellite.longitude]}
            radius={Math.min(satellite.footprintKm * 1000, 4200000)}
            pathOptions={{
              color,
              fillColor: active ? "#8cf6a1" : color,
              fillOpacity: active ? 0.34 : 0.18,
              opacity: active ? 0.9 : 0.55,
              weight: active ? 2 : 1,
            }}
            eventHandlers={{
              click: () => onSelect(satellite.id),
            }}
          />
        );
      })}

      {satellites
        .filter((satellite) => satellite.id === activeId)
        .map((satellite) => (
          <Polyline
            key={`${satellite.id}-track`}
            positions={satellite.track}
            pathOptions={{ color: "#8cf6a1", opacity: 0.95, weight: 3 }}
          />
        ))}
    </MapContainer>
  );
}
