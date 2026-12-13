import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Plus, Minus, LocateFixed } from 'lucide-react';
import type { PoleId } from '../../types/telemetry';
import type { PoleGeoConfig } from '../../constants/mapConfig';
import './liveMap.css';

export type BaseLayerId = 'map' | 'satellite' | 'terrain';

export interface PoleMapStatus {
  online: boolean;
  /** Hazard label when the pole is reporting a problem (tilt, voltage, anomaly) */
  hazard: string | null;
}

interface LeafletPoleMapProps {
  poles: PoleGeoConfig[];
  statusByPole: Record<number, PoleMapStatus>;
  selectedPoleId: PoleId;
  onSelectPole: (id: PoleId) => void;
  showMeshLinks: boolean;
  showCoverage: boolean;
  showGrid: boolean;
  rootHubId?: number;
  /** Hides the legend and compass for small dashboard cards */
  compact?: boolean;
  /** When set, clicking a pole flies the camera to it and then hands over to the 3D inspection view */
  onInspectPole?: (id: PoleId, origin: { x: number; y: number }) => void;
  /** Pole currently open in the 3D inspection view; going back to null flies the map out again */
  inspectingPoleId?: PoleId | null;
}

const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

const BASE_LAYERS: Record<BaseLayerId, { label: string; url: string; attribution: string; maxZoom: number; subdomains?: string }> = {
  map: {
    label: 'Map',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    maxZoom: 19
  },
  terrain: {
    label: 'Terrain',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data &copy; OpenStreetMap contributors, SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    maxZoom: 17,
    subdomains: 'abc'
  }
};

const ROOT_GREEN = '#16a34a';
const RELAY_BLUE = '#2563eb';
const OFFLINE_RED = '#dc2626';
const LINK_BLUE = '#2f7bff';

const TOWER_SVG =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M4.9 16.1C1 12.2 1 5.8 4.9 1.9"/><path d="M7.8 4.7a6.14 6.14 0 0 0-.8 7.5"/><circle cx="12" cy="9" r="2"/>' +
  '<path d="M16.2 4.8c2 2 2.26 5.11.8 7.47"/><path d="M19.1 1.9a9.96 9.96 0 0 1 0 14.1"/><path d="M9.5 18h5"/><path d="m8 22 4-11 4 11"/></svg>';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const roleColour = (isRoot: boolean, online: boolean) => (!online ? OFFLINE_RED : isRoot ? ROOT_GREEN : RELAY_BLUE);

const labelBackground = (isRoot: boolean, online: boolean) =>
  !online ? 'linear-gradient(180deg, #7f1d1d, #5b1414)' : isRoot ? 'linear-gradient(180deg, #14532d, #0f3f22)' : 'linear-gradient(180deg, #0f2c4f, #0a1f3a)';

const formatDistance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

export const LeafletPoleMap: React.FC<LeafletPoleMapProps> = ({
  poles,
  statusByPole,
  selectedPoleId,
  onSelectPole,
  showMeshLinks,
  showCoverage,
  showGrid,
  rootHubId = 3,
  compact = false,
  onInspectPole,
  inspectingPoleId = null
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const overlayRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectPole);
  const onInspectRef = useRef(onInspectPole);
  const [focusPoleId, setFocusPoleId] = useState<number | null>(null);
  const [baseLayer, setBaseLayer] = useState<BaseLayerId>('satellite');
  const [tilesUnavailable, setTilesUnavailable] = useState<boolean>(false);

  useEffect(() => {
    onSelectRef.current = onSelectPole;
    onInspectRef.current = onInspectPole;
  }, [onSelectPole, onInspectPole]);

  const fitToPoles = useCallback(
    (animated = false) => {
      const map = mapRef.current;
      if (!map || poles.length === 0) return;
      const bounds = L.latLngBounds([]);
      poles.forEach((p) => bounds.extend(L.latLng(p.lat, p.lng).toBounds(p.coverageRadius * 2)));
      if (animated && !prefersReducedMotion()) map.flyToBounds(bounds, { padding: [40, 40], duration: 0.9 });
      else map.fitBounds(bounds, { padding: [40, 40] });
    },
    [poles]
  );

  // Camera travels from the network view down onto the pole, then the 3D view takes over
  const flyIntoPole = useCallback((pole: PoleGeoConfig) => {
    const map = mapRef.current;
    const inspect = onInspectRef.current;
    if (!map || !inspect) return;
    const target = L.latLng(pole.lat, pole.lng);
    const zoom = Math.min(map.getMaxZoom(), 18);
    setFocusPoleId(pole.id);
    let done = false;
    let timer = 0;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      map.off('moveend', finish);
      const pt = map.latLngToContainerPoint(target);
      onInspectRef.current?.(pole.id as PoleId, { x: pt.x, y: pt.y });
    };
    if (prefersReducedMotion()) {
      map.setView(target, zoom, { animate: false });
      finish();
      return;
    }
    map.on('moveend', finish);
    // Leaflet skips moveend when already at the target; never leave the operator waiting
    timer = window.setTimeout(finish, 1700);
    map.flyTo(target, zoom, { duration: 1.1, easeLinearity: 0.2 });
  }, []);

  // Back from the 3D view: pull the camera out to the whole network again
  const prevInspecting = useRef<PoleId | null>(inspectingPoleId);
  useEffect(() => {
    const prev = prevInspecting.current;
    prevInspecting.current = inspectingPoleId;
    if (prev !== null && inspectingPoleId === null) {
      setFocusPoleId(null);
      fitToPoles(true);
    }
  }, [inspectingPoleId, fitToPoles]);

  // Create the Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, { zoomControl: false, attributionControl: true, zoomSnap: 0.25 });
    L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 160 }).addTo(map);
    overlayRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Keep Leaflet's size in step with the card (fullscreen toggle, window resizes)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => map.invalidateSize());
    observer?.observe(el);

    return () => {
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      baseLayerRef.current = null;
    };
  }, []);

  // Frame the poles on mount and whenever the pole geometry itself changes; a parent
  // re-render must never snap the view back after the operator has panned or zoomed.
  const poleGeometryKey = poles.map((p) => `${p.id}:${p.lat}:${p.lng}:${p.coverageRadius}`).join('|');
  const fitRef = useRef(fitToPoles);
  useEffect(() => {
    fitRef.current = fitToPoles;
  }, [fitToPoles]);
  useEffect(() => {
    fitRef.current();
  }, [poleGeometryKey]);

  // Base layer switching, with an honest notice when tiles cannot be fetched (air-gapped sites)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cfg = BASE_LAYERS[baseLayer];
    let loaded = 0;
    let failed = 0;
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {})
    });
    layer.on('tileload', () => {
      loaded += 1;
      setTilesUnavailable(false);
    });
    layer.on('tileerror', () => {
      failed += 1;
      if (loaded === 0 && failed >= 3) setTilesUnavailable(true);
    });
    if (baseLayerRef.current) map.removeLayer(baseLayerRef.current);
    layer.addTo(map);
    layer.bringToBack();
    baseLayerRef.current = layer;
  }, [baseLayer]);

  // Poles, coverage circles, mesh links and grid
  useEffect(() => {
    const map = mapRef.current;
    const group = overlayRef.current;
    if (!map || !group) return;
    group.clearLayers();

    if (showGrid) {
      const b = map.getBounds().pad(1);
      const step = 0.002; // ~220 m of latitude
      const lineStyle: L.PolylineOptions = { color: '#ffffff', weight: 1, opacity: 0.35, interactive: false };
      for (let lat = Math.floor(b.getSouth() / step) * step; lat <= b.getNorth(); lat += step) {
        L.polyline([[lat, b.getWest()], [lat, b.getEast()]], lineStyle).addTo(group);
      }
      for (let lng = Math.floor(b.getWest() / step) * step; lng <= b.getEast(); lng += step) {
        L.polyline([[b.getSouth(), lng], [b.getNorth(), lng]], lineStyle).addTo(group);
      }
    }

    const root = poles.find((p) => p.id === rootHubId);

    if (showCoverage) {
      poles.forEach((p) => {
        const st = statusByPole[p.id];
        const colour = st?.online ? (p.id === rootHubId ? ROOT_GREEN : RELAY_BLUE) : '#94a3b8';
        L.circle([p.lat, p.lng], {
          radius: p.coverageRadius,
          color: colour,
          weight: 2,
          opacity: 0.85,
          fillColor: colour,
          fillOpacity: p.id === selectedPoleId ? 0.28 : 0.2,
          interactive: false
        }).addTo(group);
      });
    }

    if (showMeshLinks && root) {
      poles
        .filter((p) => p.id !== rootHubId)
        .forEach((p) => {
          const a = L.latLng(p.lat, p.lng);
          const b = L.latLng(root.lat, root.lng);
          const linkUp = Boolean(statusByPole[p.id]?.online && statusByPole[root.id]?.online);
          L.polyline([a, b], { color: '#ffffff', weight: 7, opacity: 0.55, interactive: false }).addTo(group);
          L.polyline([a, b], { color: LINK_BLUE, weight: 4, opacity: linkUp ? 1 : 0.6, dashArray: '10 8', interactive: false }).addTo(group);
          // Sit the label nearer the relay end so it never covers the hub's own label.
          const t = 0.3;
          const mid = L.latLng(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t);
          L.marker(mid, {
            interactive: false,
            keyboard: false,
            icon: L.divIcon({
              className: 'nk-rf-icon',
              html: `<span class="nk-rf-label" title="Straight-line distance between configured pole positions">RF: ${formatDistance(map.distance(a, b))}</span>`,
              iconSize: [0, 0]
            })
          }).addTo(group);
        });
    }

    poles.forEach((p) => {
      const st = statusByPole[p.id] ?? { online: false, hazard: null };
      const isRoot = p.id === rootHubId;
      const selected = p.id === selectedPoleId;
      const focused = p.id === focusPoleId;
      const role = isRoot ? 'Root Hub' : 'Relay';
      const html =
        `<div class="nk-pole${selected ? ' nk-pole--selected' : ''}${focused ? ' nk-pole--focus' : ''}">` +
        `<div class="nk-pole__pin" style="background:${roleColour(isRoot, st.online)}">${TOWER_SVG}` +
        (st.hazard ? `<span class="nk-pole__warn" title="${escapeHtml(st.hazard)}">!</span>` : '') +
        `</div>` +
        `<div class="nk-pole__label" style="background:${labelBackground(isRoot, st.online)}">P${p.id}<br/>(${role})</div>` +
        `</div>`;
      const marker = L.marker([p.lat, p.lng], {
        title: `${p.name}: ${st.online ? 'online' : 'offline'}${st.hazard ? `, ${st.hazard}` : ''}`,
        alt: p.name,
        riseOnHover: true,
        zIndexOffset: selected ? 1000 : 0,
        icon: L.divIcon({ className: 'nk-pole-icon', html, iconSize: [120, 112], iconAnchor: [60, 24] })
      });
      const activate = () => {
        onSelectRef.current(p.id as PoleId);
        flyIntoPole(p);
      };
      marker.on('click', activate);
      marker.on('keypress', (e: L.LeafletKeyboardEvent) => {
        if (e.originalEvent.key === 'Enter' || e.originalEvent.key === ' ') activate();
      });
      marker.addTo(group);
    });
  }, [poles, statusByPole, selectedPoleId, focusPoleId, flyIntoPole, showMeshLinks, showCoverage, showGrid, rootHubId]);

  return (
    <div className={compact ? 'nk-livemap nk-livemap--compact' : 'nk-livemap'}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />

      <div className="nk-map-overlay nk-layer-tabs" role="group" aria-label="Base map">
        {(Object.keys(BASE_LAYERS) as BaseLayerId[]).map((id) => (
          <button key={id} type="button" aria-pressed={baseLayer === id} onClick={() => setBaseLayer(id)}>
            {BASE_LAYERS[id].label}
          </button>
        ))}
      </div>

      {!compact && <div className="nk-map-overlay nk-compass" aria-label="North is up" role="img">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M7 0 L12 13 L7 10 L2 13 Z" fill="#ef4444" />
        </svg>
        <span style={{ marginTop: '3px' }}>N</span>
      </div>}

      {tilesUnavailable && (
        <div className="nk-map-overlay nk-tiles-note" role="status">
          Map tiles could not be loaded (no internet connection). Pole positions, links and coverage are still shown.
        </div>
      )}

      <div className="nk-map-overlay nk-zoom">
        <div className="nk-zoom__group">
          <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
            <Plus size={22} />
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>
            <Minus size={22} />
          </button>
        </div>
        <button type="button" className="nk-zoom__locate" aria-label="Fit all poles in view" title="Fit all poles in view" onClick={() => fitToPoles()}>
          <LocateFixed size={21} />
        </button>
      </div>

      {!compact && <div className="nk-map-overlay nk-legend" aria-label="Map legend">
        <span>
          <i style={{ width: '14px', height: '14px', borderRadius: '50%', background: ROOT_GREEN }} /> Root Hub
        </span>
        <span>
          <i style={{ width: '14px', height: '14px', borderRadius: '50%', background: RELAY_BLUE }} /> Relay Pole
        </span>
        <span>
          <i style={{ width: '30px', borderTop: `3px dashed ${LINK_BLUE}` }} /> Mesh Link
        </span>
        <span>
          <i style={{ width: '20px', height: '20px', borderRadius: '50%', background: 'rgba(22,163,74,0.3)', border: '1px solid rgba(22,163,74,0.5)' }} /> Coverage Area
        </span>
        <span>
          <i style={{ width: '14px', height: '14px', borderRadius: '50%', background: OFFLINE_RED }} /> Offline
        </span>
      </div>}
    </div>
  );
};
