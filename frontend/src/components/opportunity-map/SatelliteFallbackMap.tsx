"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { feature } from "topojson-client";
import type { CatalogCountry, CountrySummaryMarker, MapTheme, TradeArcItem } from "./types";

interface SatelliteFallbackMapProps {
  theme: MapTheme;
  origin: CatalogCountry;
  countries: CountrySummaryMarker[];
  tradeArcs: TradeArcItem[];
  selectedIso3: string | null;
  numIdToIso3: Record<string, string>;
  onHoverCountry: (iso3OrNull: string | null, nameHint: string | null, coords: { x: number; y: number } | null) => void;
  onSelectCountry: (iso3OrId: string, nameHint?: string) => void;
}

export function SatelliteFallbackMap({
  theme,
  origin,
  countries,
  tradeArcs,
  selectedIso3,
  numIdToIso3,
  onHoverCountry,
  onSelectCountry,
}: SatelliteFallbackMapProps) {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const geoLayerRef = useRef<L.GeoJSON | null>(null);

  const cbRef = useRef({ onHoverCountry, onSelectCountry });
  cbRef.current = { onHoverCountry, onSelectCountry };

  useEffect(() => {
    const el = mapDivRef.current;
    if (!el || mapInstanceRef.current) return;
    let cancelled = false;
    const abortController = new AbortController();

    // Equirectangular EPSG:4326 so bundled NASA Blue Marble aligns 1:1 with zero WebGL or external tile dependency
    const map = L.map(el, {
      crs: L.CRS.EPSG4326,
      center: [22, 18],
      zoom: 1.6,
      minZoom: 1,
      maxZoom: 6,
      maxBounds: [
        [-90, -180],
        [90, 180],
      ],
      maxBoundsViscosity: 0.9,
      zoomControl: false,
      attributionControl: false,
      worldCopyJump: false,
      zoomAnimation: false,
      fadeAnimation: false,
    });

    L.imageOverlay(
      "/assets/globe/day_4k.webp",
      [
        [-90, -180],
        [90, 180],
      ],
      { opacity: 1, errorOverlayUrl: "/assets/globe/day_2k.webp" }
    ).addTo(map);

    map.fitBounds(
      [
        [-72, -165],
        [78, 170],
      ],
      { animate: false }
    );

    const safeInvalidate = () => {
      if (cancelled || mapInstanceRef.current !== map) return;
      const pane = (map as unknown as { _mapPane?: HTMLElement; _loaded?: boolean })._mapPane;
      const loaded = (map as unknown as { _loaded?: boolean })._loaded;
      if (!loaded || !pane || !el.isConnected) return;
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // Ignore transient resize callbacks during unmount
      }
    };

    const t1 = window.setTimeout(safeInvalidate, 60);
    const resizeObs = new ResizeObserver(() => {
      safeInvalidate();
    });
    resizeObs.observe(el);

    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;

    // Load Natural Earth country boundaries for hover + click
    fetch("/assets/globe/countries-110m.json", { signal: abortController.signal })
      .then((r) => r.json())
      .then((topo) => {
        if (cancelled || mapInstanceRef.current !== map) return;
        const pane = (map as unknown as { _mapPane?: HTMLElement })._mapPane;
        if (!pane || !el.isConnected) return;
        const geo = feature(topo, topo.objects.countries) as any;
        const gLayer = L.geoJSON(geo, {
          style: () => ({
            color: "#BAE6FD",
            weight: 0.7,
            opacity: 0.35,
            fillColor: "#14B8A6",
            fillOpacity: 0.02,
          }),
          onEachFeature: (feat, layer) => {
            const numId = String(feat.id ?? "").padStart(3, "0");
            const iso3 = numIdToIso3[numId] || numId;
            const name = String(feat.properties?.name || iso3);
            layer.on("mouseover", (e: any) => {
              (layer as L.Path).setStyle({ fillOpacity: 0.16, weight: 1.5, color: "#14B8A6" });
              const ev = e.originalEvent as MouseEvent | undefined;
              cbRef.current.onHoverCountry(iso3, name, ev ? { x: ev.clientX, y: ev.clientY } : null);
            });
            layer.on("mouseout", () => {
              gLayer.resetStyle(layer);
              cbRef.current.onHoverCountry(null, null, null);
            });
            layer.on("click", () => {
              cbRef.current.onSelectCountry(iso3, name);
            });
          },
        }).addTo(map);
        geoLayerRef.current = gLayer;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      abortController.abort();
      window.clearTimeout(t1);
      resizeObs.disconnect();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
      geoLayerRef.current = null;
      try {
        map.stop();
        map.off();
        map.remove();
      } catch {
        // Ignore teardown races if container already detached
      }
    };
  }, [numIdToIso3]);

  useEffect(() => {
    const group = layerGroupRef.current;
    const map = mapInstanceRef.current;
    const el = mapDivRef.current;
    if (!group || !map || !el || !el.isConnected) return;
    const pane = (map as unknown as { _mapPane?: HTMLElement; _loaded?: boolean })._mapPane;
    const loaded = (map as unknown as { _loaded?: boolean })._loaded;
    if (!loaded || !pane) return;
    group.clearLayers();

    // Origin Pulse Marker
    L.circleMarker([origin.lat, origin.lng], {
      radius: 8,
      color: "#39A9C9",
      weight: 2,
      fillColor: "#1769AA",
      fillOpacity: 0.85,
    })
      .bindTooltip(`${origin.flag} ${origin.name} (Origin)`)
      .addTo(group);

    // Trade & Logistics Arcs
    for (const arc of tradeArcs) {
      const dashArray = arc.line_style === "dotted" ? "2, 6" : arc.line_style === "dashed" ? "7, 5" : undefined;
      L.polyline(
        [
          [arc.from_lat, arc.from_lng],
          [(arc.from_lat + arc.to_lat) / 2 + 6, (arc.from_lng + arc.to_lng) / 2],
          [arc.to_lat, arc.to_lng],
        ],
        {
          color: arc.to_iso3 === selectedIso3 ? "#14B8A6" : "#38BDF8",
          weight: arc.to_iso3 === selectedIso3 ? 2.6 : 1.4,
          opacity: arc.to_iso3 === selectedIso3 ? 0.95 : 0.65,
          dashArray,
        }
      ).addTo(group);
    }

    // Scored Destination Halos & Pins
    for (const c of countries) {
      const radius = c.iso3 === selectedIso3 ? 11 : 7;
      const color = c.news_pulse === "red" ? "#C84F55" : c.has_genuine_gap ? "#14B8A6" : "#38BDF8";
      const marker = L.circleMarker([c.lat, c.lng], {
        radius,
        color,
        weight: c.iso3 === selectedIso3 ? 3 : 1.8,
        fillColor: color,
        fillOpacity: 0.32,
      });
      marker.on("mouseover", (e: any) => {
        const ev = e.originalEvent as MouseEvent | undefined;
        cbRef.current.onHoverCountry(c.iso3, c.name, ev ? { x: ev.clientX, y: ev.clientY } : null);
      });
      marker.on("mouseout", () => cbRef.current.onHoverCountry(null, null, null));
      marker.on("click", () => cbRef.current.onSelectCountry(c.iso3, c.name));
      marker.addTo(group);
    }

    if (selectedIso3) {
      const target = countries.find((c) => c.iso3 === selectedIso3);
      if (target && Number.isFinite(target.lat) && Number.isFinite(target.lng)) {
        map.setView([target.lat, target.lng], 3, { animate: false });
      }
    }
  }, [countries, tradeArcs, origin, selectedIso3]);

  return (
    <div
      className={`relative h-full w-full ${theme === "dark" ? "bg-[#060E1B]" : "bg-[#E6F0F7]"}`}
      aria-label="2D NASA Satellite Fallback Opportunity Map"
    >
      <div ref={mapDivRef} className="h-full w-full z-0" />
    </div>
  );
}
