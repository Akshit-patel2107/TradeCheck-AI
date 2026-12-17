"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { feature } from "topojson-client";
import type {
  CatalogCountry,
  CountrySummaryMarker,
  GlobeConfig,
  MapTheme,
  TradeArcItem,
  ViewMode,
} from "./types";

interface PhotorealGlobeProps {
  theme: MapTheme;
  viewMode: ViewMode;
  config: GlobeConfig;
  month: number;
  origin: CatalogCountry;
  countries: CountrySummaryMarker[];
  tradeArcs: TradeArcItem[];
  selectedIso3: string | null;
  hoveredIso3: string | null;
  numIdToIso3: Record<string, string>;
  onHoverCountry: (iso3OrNull: string | null, nameHint: string | null, coords: { x: number; y: number } | null) => void;
  onSelectCountry: (iso3OrId: string, nameHint?: string) => void;
  onWebglUnavailable: () => void;
}

interface ParsedPolygon {
  id: string;
  name: string;
  iso3: string;
  bbox: [number, number, number, number]; // minLng, minLat, maxLng, maxLat
  rings: number[][][];
}

const EARTH_RADIUS = 1.0;

function latLngToVec3(lat: number, lng: number, radius = EARTH_RADIUS): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.cos(phi);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  return new THREE.Vector3(x, y, z);
}

function vec3ToLatLng(vec: THREE.Vector3): { lat: number; lng: number } {
  const norm = vec.clone().normalize();
  const lat = 90 - Math.acos(Math.max(-1, Math.min(1, norm.y))) * (180 / Math.PI);
  let theta = Math.atan2(norm.z, -norm.x);
  if (theta < 0) theta += Math.PI * 2;
  const lng = theta * (180 / Math.PI) - 180;
  return { lat, lng };
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (Math.abs(xi - xj) > 180) continue; // skip antimeridian wrap artifacts
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findCountryAtLatLng(lat: number, lng: number, polygons: ParsedPolygon[]): ParsedPolygon | null {
  for (const poly of polygons) {
    const [minX, minY, maxX, maxY] = poly.bbox;
    if (lng < minX || lng > maxX || lat < minY || lat > maxY) continue;
    for (const ring of poly.rings) {
      if (pointInRing(lng, lat, ring)) return poly;
    }
  }
  return null;
}

function computeSunDirection(month: number, mode: "utc" | "daylight", focusVec?: THREE.Vector3): THREE.Vector3 {
  if (mode === "daylight" && focusVec) {
    return focusVec.clone().normalize().add(new THREE.Vector3(0.35, 0.2, 0.35)).normalize();
  }
  const now = new Date();
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  // Subsolar longitude moves west 15 deg/hour from Greenwich at 12:00 UTC
  const sunLng = (12 - utcHours) * 15;
  // Seasonal solar declination (-23.4 to +23.4 deg)
  const decl = -23.44 * Math.cos(((month - 1) * 30.4 + 10) * (Math.PI / 180));
  return latLngToVec3(decl, sunLng, 1.0).normalize();
}

function makeRadialHaloTexture(hexColor: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, hexColor);
  grad.addColorStop(0.35, `${hexColor}88`);
  grad.addColorStop(0.7, `${hexColor}22`);
  grad.addColorStop(1, `${hexColor}00`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function PhotorealGlobe({
  theme,
  viewMode,
  config,
  month,
  origin,
  countries,
  tradeArcs,
  selectedIso3,
  hoveredIso3,
  numIdToIso3,
  onHoverCountry,
  onSelectCountry,
  onWebglUnavailable,
}: PhotorealGlobeProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [tierLabel, setTierLabel] = useState<string>("2K");
  const [loadingStage, setLoadingStage] = useState<string>("Initializing NASA Earth...");

  const polygonsRef = useRef<ParsedPolygon[]>([]);
  const countriesMapRef = useRef<Map<string, CountrySummaryMarker>>(new Map());
  countriesMapRef.current = new Map(countries.map((c) => [c.iso3, c]));

  const callbacksRef = useRef({ onHoverCountry, onSelectCountry, onWebglUnavailable });
  callbacksRef.current = { onHoverCountry, onSelectCountry, onWebglUnavailable };

  const stateRef = useRef({
    theme,
    viewMode,
    config,
    month,
    selectedIso3,
    hoveredIso3,
    origin,
    countries,
    tradeArcs,
  });
  stateRef.current = {
    theme,
    viewMode,
    config,
    month,
    selectedIso3,
    hoveredIso3,
    origin,
    countries,
    tradeArcs,
  };

  // Three.js mutable refs for reactive updates without recreating context
  const sceneRefs = useRef<{
    earthMat?: THREE.ShaderMaterial;
    cloudsMesh?: THREE.Mesh;
    bordersGroup?: THREE.Group;
    highlightGroup?: THREE.Group;
    overlaysGroup?: THREE.Group;
    arcsGroup?: THREE.Group;
    gridGroup?: THREE.Group;
    starsPoints?: THREE.Points;
    camera?: THREE.PerspectiveCamera;
    targetCamQuat?: THREE.Quaternion | null;
    targetCamDist?: number;
    camSpherical?: { theta: number; phi: number; radius: number };
    pulseMeshes?: { mesh: THREE.Mesh; baseScale: number; phase: number; speed: number }[];
    arcParticles?: { mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; speed: number; t: number }[];
    rebuildDynamicOverlays?: () => void;
    rebuildHighlight?: () => void;
    flyToLatLng?: (lat: number, lng: number, dist?: number) => void;
  }>({});

  // WebGL context bootstrap + progressive 2K -> 4K -> 8K NASA asset load
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // WebGL availability check
    const probeCanvas = document.createElement("canvas");
    const gl = (probeCanvas.getContext("webgl2") ||
      probeCanvas.getContext("webgl") ||
      probeCanvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) {
      callbacksRef.current.onWebglUnavailable();
      return;
    }

    const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    const width = container.clientWidth || window.innerWidth;
    const cores = navigator.hardwareConcurrency || 4;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    const autoTier: "8k" | "4k" | "2k" =
      width >= 1100 && maxTexSize >= 8192 && cores >= 4
        ? "8k"
        : width >= 700 && maxTexSize >= 4096
          ? "4k"
          : "2k";
    const resolvedTier = stateRef.current.config.textureTier === "auto" ? autoTier : stateRef.current.config.textureTier;
    const deferClouds = autoTier === "2k" || reducedMotion;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      callbacksRef.current.onWebglUnavailable();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, container.clientWidth / Math.max(1, container.clientHeight), 0.1, 100);
    const camSpherical = { theta: 1.38, phi: 1.12, radius: 2.75 }; // Starts angled cleanly over India / Europe / GCC
    sceneRefs.current.camera = camera;
    sceneRefs.current.camSpherical = camSpherical;

    const updateCameraFromSpherical = () => {
      const r = camSpherical.radius;
      const sinPhi = Math.sin(camSpherical.phi);
      camera.position.set(
        r * sinPhi * Math.cos(camSpherical.theta),
        r * Math.cos(camSpherical.phi),
        r * sinPhi * Math.sin(camSpherical.theta)
      );
      camera.lookAt(0, 0, 0);
    };
    updateCameraFromSpherical();

    // Subtle Realistic Starfield
    const starCount = 1800;
    const starPos = new Float32Array(starCount * 3);
    const starCols = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const dist = 28 + Math.random() * 24;
      const u = Math.random();
      const v = Math.random();
      const th = 2 * Math.PI * u;
      const ph = Math.acos(2 * v - 1);
      starPos[i * 3] = dist * Math.sin(ph) * Math.cos(th);
      starPos[i * 3 + 1] = dist * Math.cos(ph);
      starPos[i * 3 + 2] = dist * Math.sin(ph) * Math.sin(th);
      const tint = 0.78 + Math.random() * 0.22;
      starCols[i * 3] = tint;
      starCols[i * 3 + 1] = tint;
      starCols[i * 3 + 2] = Math.min(1.0, tint + 0.08);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starCols, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.075,
      vertexColors: true,
      transparent: true,
      opacity: stateRef.current.theme === "dark" ? 0.88 : 0.14,
      depthWrite: false,
    });
    const starsPoints = new THREE.Points(starGeo, starMat);
    scene.add(starsPoints);
    sceneRefs.current.starsPoints = starsPoints;

    // Load 2K NASA textures synchronously/immediately, then upgrade to 4K/8K
    const texLoader = new THREE.TextureLoader();
    const loadTex = (url: string, srgb = false) =>
      new Promise<THREE.Texture>((resolve) => {
        texLoader.load(
          url,
          (t) => {
            t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            resolve(t);
          },
          undefined,
          () => resolve(new THREE.Texture())
        );
      });

    const earthGroup = new THREE.Group();
    scene.add(earthGroup);

    const earthMat = new THREE.ShaderMaterial({
      uniforms: {
        uDayMap: { value: new THREE.Texture() },
        uNightMap: { value: new THREE.Texture() },
        uSpecularMap: { value: new THREE.Texture() },
        uBumpMap: { value: new THREE.Texture() },
        uSunDir: { value: computeSunDirection(stateRef.current.month, stateRef.current.config.solarMode) },
        uShowNight: { value: stateRef.current.config.showNightLights ? 1.0 : 0.0 },
        uSeasonPhase: { value: Math.sin(((stateRef.current.month - 1) / 11) * Math.PI * 2) },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uDayMap;
        uniform sampler2D uNightMap;
        uniform sampler2D uSpecularMap;
        uniform sampler2D uBumpMap;
        uniform vec3 uSunDir;
        uniform float uShowNight;
        uniform float uSeasonPhase;

        varying vec2 vUv;
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;

        void main() {
          vec3 dayCol = texture2D(uDayMap, vUv).rgb;
          vec3 nightCol = texture2D(uNightMap, vUv).rgb;
          float specMask = texture2D(uSpecularMap, vUv).r;

          // Subtle terrain relief gradient from ETOPO/SRTM bump map
          vec2 texel = vec2(1.0 / 2048.0, 1.0 / 1024.0);
          float hL = texture2D(uBumpMap, vUv - vec2(texel.x, 0.0)).r;
          float hR = texture2D(uBumpMap, vUv + vec2(texel.x, 0.0)).r;
          float hD = texture2D(uBumpMap, vUv - vec2(0.0, texel.y)).r;
          float hU = texture2D(uBumpMap, vUv + vec2(0.0, texel.y)).r;
          vec3 bumpOffset = vec3((hL - hR) * 0.28, (hD - hU) * 0.28, 0.0);
          vec3 N = normalize(vNormalWorld + bumpOffset);

          // Seasonal high-latitude vegetation / snow subtle tint
          float latFactor = smoothstep(0.45, 0.9, abs(vUv.y - 0.5) * 2.0);
          dayCol = mix(dayCol, dayCol * vec3(1.02 + 0.05 * uSeasonPhase, 1.02, 1.03 - 0.04 * uSeasonPhase), latFactor * 0.45);

          float ndl = dot(N, normalize(uSunDir));
          float dayFactor = smoothstep(-0.14, 0.24, ndl);

          // Warm twilight scatter band along solar terminator
          float twilight = exp(-pow(ndl * 6.5, 2.0)) * 0.26;
          vec3 twilightCol = vec3(1.0, 0.54, 0.22) * twilight;

          // Ocean-only specular sun glint
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 42.0) * smoothstep(0.3, 0.75, specMask) * max(ndl, 0.0);
          vec3 oceanGlint = vec3(0.75, 0.90, 1.0) * spec * 0.52;

          // Crisp sunlit day + subtle ambient earthshine
          vec3 litDay = dayCol * (0.20 + 0.96 * max(ndl, 0.0)) + twilightCol + oceanGlint;
          vec3 darkSide = dayCol * 0.14 + nightCol * (uShowNight > 0.5 ? 1.35 : 0.18);

          vec3 finalCol = mix(darkSide, litDay, dayFactor);
          // Subtle Fresnel blue limb scatter directly on surface edge
          float rim = pow(1.0 - max(dot(normalize(vNormalWorld), V), 0.0), 3.4);
          finalCol += vec3(0.16, 0.48, 0.88) * rim * 0.24;

          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });
    sceneRefs.current.earthMat = earthMat;

    const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS, 96, 64), earthMat);
    earthGroup.add(earthMesh);

    // Custom Rayleigh & Fresnel Atmospheric Rim Shader
    const atmosMat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: computeSunDirection(stateRef.current.month, stateRef.current.config.solarMode) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vNormal = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        varying vec3 vNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(0.66 - dot(vNormal, V), 3.2);
          float sunSide = 0.45 + 0.55 * smoothstep(-0.3, 0.4, dot(vNormal, normalize(uSunDir)));
          vec3 glow = vec3(0.22, 0.62, 0.98) * clamp(fresnel, 0.0, 1.0) * sunSide * 0.95;
          gl_FragColor = vec4(glow, clamp(fresnel * 0.85, 0.0, 0.78));
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const atmosMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.058, 64, 48), atmosMat);
    earthGroup.add(atmosMesh);

    // Rotating Cloud Sphere (deferred cleanly on low-end/mobile)
    const cloudMat = new THREE.MeshPhongMaterial({
      transparent: true,
      opacity: stateRef.current.config.showClouds && !deferClouds ? 0.34 : 0.0,
      depthWrite: false,
      color: 0xffffff,
    });
    const cloudsMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.012, 64, 48), cloudMat);
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.25);
    scene.add(ambientLight);
    earthGroup.add(cloudsMesh);
    sceneRefs.current.cloudsMesh = cloudsMesh;

    // Layer Groups
    const bordersGroup = new THREE.Group();
    const highlightGroup = new THREE.Group();
    const overlaysGroup = new THREE.Group();
    const arcsGroup = new THREE.Group();
    const gridGroup = new THREE.Group();
    earthGroup.add(bordersGroup, gridGroup, highlightGroup, overlaysGroup, arcsGroup);
    sceneRefs.current.bordersGroup = bordersGroup;
    sceneRefs.current.highlightGroup = highlightGroup;
    sceneRefs.current.overlaysGroup = overlaysGroup;
    sceneRefs.current.arcsGroup = arcsGroup;
    sceneRefs.current.gridGroup = gridGroup;

    // Build optional translucent analysis grid (keeps Earth visible underneath!)
    const gridPoints: THREE.Vector3[] = [];
    for (let lat = -60; lat <= 75; lat += 15) {
      for (let lng = -180; lng < 180; lng += 12) {
        gridPoints.push(latLngToVec3(lat, lng, EARTH_RADIUS * 1.0045));
        gridPoints.push(latLngToVec3(lat, lng + 12, EARTH_RADIUS * 1.0045));
      }
    }
    for (let lng = -180; lng < 180; lng += 20) {
      for (let lat = -75; lat < 75; lat += 10) {
        gridPoints.push(latLngToVec3(lat, lng, EARTH_RADIUS * 1.0045));
        gridPoints.push(latLngToVec3(lat + 10, lng, EARTH_RADIUS * 1.0045));
      }
    }
    const gridGeo = new THREE.BufferGeometry().setFromPoints(gridPoints);
    const gridLines = new THREE.LineSegments(
      gridGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.16 })
    );
    gridGroup.add(gridLines);
    gridGroup.visible = stateRef.current.config.showAnalysisGrid;

    // Progressive Texture Loading: 2K instant -> 4K/8K upgrade
    let cancelled = false;
    (async () => {
      const [day2, night2, bump2, spec2] = await Promise.all([
        loadTex("/assets/globe/day_2k.webp", true),
        loadTex("/assets/globe/night_2k.webp", true),
        loadTex("/assets/globe/bump_2k.webp", false),
        loadTex("/assets/globe/specular_2k.webp", false),
      ]);
      if (cancelled) return;
      earthMat.uniforms.uDayMap.value = day2;
      earthMat.uniforms.uNightMap.value = night2;
      earthMat.uniforms.uBumpMap.value = bump2;
      earthMat.uniforms.uSpecularMap.value = spec2;
      earthMat.needsUpdate = true;
      setTierLabel("2K");
      setLoadingStage("");

      if (!deferClouds) {
        const cloudsTex = await loadTex("/assets/globe/clouds_2k.webp", true);
        if (!cancelled) {
          cloudMat.map = cloudsTex;
          cloudMat.needsUpdate = true;
        }
      }

      if (resolvedTier === "4k" || resolvedTier === "8k") {
        const [day4, night4, bump4, spec4] = await Promise.all([
          loadTex("/assets/globe/day_4k.webp", true),
          loadTex("/assets/globe/night_4k.webp", true),
          loadTex("/assets/globe/bump_4k.webp", false),
          loadTex("/assets/globe/specular_4k.webp", false),
        ]);
        if (!cancelled) {
          earthMat.uniforms.uDayMap.value = day4;
          earthMat.uniforms.uNightMap.value = night4;
          earthMat.uniforms.uBumpMap.value = bump4;
          earthMat.uniforms.uSpecularMap.value = spec4;
          setTierLabel("4K");
        }
      }

      if (resolvedTier === "8k") {
        const day8 = await loadTex("/assets/globe/day_8k.webp", true);
        if (!cancelled) {
          earthMat.uniforms.uDayMap.value = day8;
          setTierLabel("8K NASA");
        }
      }
    })();

    // Load Natural Earth TopoJSON & Build Thin Borders + Spatial Lookup
    (async () => {
      try {
        const resp = await fetch("/assets/globe/countries-110m.json");
        const topo = await resp.json();
        const geo = feature(topo, topo.objects.countries) as any;
        const parsed: ParsedPolygon[] = [];
        const borderVertices: THREE.Vector3[] = [];

        for (const f of geo.features || []) {
          const numId = String(f.id ?? "").padStart(3, "0");
          const iso3 = numIdToIso3[numId] || numId;
          const name = String(f.properties?.name || iso3);
          const geom = f.geometry;
          if (!geom) continue;
          const rawRings: number[][][] =
            geom.type === "Polygon"
              ? geom.coordinates
              : geom.type === "MultiPolygon"
                ? geom.coordinates.flat(1)
                : [];

          let minX = 180, minY = 90, maxX = -180, maxY = -90;
          for (const ring of rawRings) {
            for (let i = 0; i < ring.length; i++) {
              const [lng, lat] = ring[i];
              if (lng < minX) minX = lng;
              if (lng > maxX) maxX = lng;
              if (lat < minY) minY = lat;
              if (lat > maxY) maxY = lat;
              if (i > 0) {
                const [pLng, pLat] = ring[i - 1];
                if (Math.abs(lng - pLng) < 90) {
                  borderVertices.push(latLngToVec3(pLat, pLng, EARTH_RADIUS * 1.0022));
                  borderVertices.push(latLngToVec3(lat, lng, EARTH_RADIUS * 1.0022));
                }
              }
            }
          }
          parsed.push({ id: numId, name, iso3, bbox: [minX, minY, maxX, maxY], rings: rawRings });
        }

        if (!cancelled) {
          polygonsRef.current = parsed;
          const bGeo = new THREE.BufferGeometry().setFromPoints(borderVertices);
          const bMat = new THREE.LineBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.24 });
          bordersGroup.add(new THREE.LineSegments(bGeo, bMat));
          bordersGroup.visible = stateRef.current.config.showBorders;
          sceneRefs.current.rebuildHighlight?.();
        }
      } catch {
        // non-fatal if atlas failed
      }
    })();

    const haloTeal = makeRadialHaloTexture("#14B8A6");
    const haloAmber = makeRadialHaloTexture("#D69B36");
    const haloRed = makeRadialHaloTexture("#C84F55");
    const haloBlue = makeRadialHaloTexture("#39A9C9");

    // Highlight Selected / Hovered Country Borders + Subtle Tint
    const rebuildHighlight = () => {
      while (highlightGroup.children.length > 0) {
        const ch = highlightGroup.children.pop() as THREE.Object3D;
        (ch as any).geometry?.dispose?.();
      }
      const targets = [stateRef.current.hoveredIso3, stateRef.current.selectedIso3].filter(Boolean) as string[];
      if (targets.length === 0) return;

      for (const poly of polygonsRef.current) {
        const isSel = poly.iso3 === stateRef.current.selectedIso3 || poly.id === stateRef.current.selectedIso3;
        const isHov = poly.iso3 === stateRef.current.hoveredIso3 || poly.id === stateRef.current.hoveredIso3;
        if (!isSel && !isHov) continue;

        const verts: THREE.Vector3[] = [];
        for (const ring of poly.rings) {
          for (let i = 1; i < ring.length; i++) {
            const [pLng, pLat] = ring[i - 1];
            const [lng, lat] = ring[i];
            if (Math.abs(lng - pLng) < 90) {
              verts.push(latLngToVec3(pLat, pLng, EARTH_RADIUS * 1.0038));
              verts.push(latLngToVec3(lat, lng, EARTH_RADIUS * 1.0038));
            }
          }
        }
        const geo = new THREE.BufferGeometry().setFromPoints(verts);
        const mat = new THREE.LineBasicMaterial({
          color: isSel ? 0x14b8a6 : 0x7dd3fc,
          transparent: true,
          opacity: isSel ? 0.95 : 0.72,
        });
        highlightGroup.add(new THREE.LineSegments(geo, mat));
      }
    };
    sceneRefs.current.rebuildHighlight = rebuildHighlight;

    // Build Radial Score Halos, Genuine Supply Gap Rings, Geotagged News Pulses & Trade/Logistics Arcs
    const rebuildDynamicOverlays = () => {
      while (overlaysGroup.children.length > 0) {
        const ch = overlaysGroup.children.pop() as THREE.Object3D;
        (ch as any).geometry?.dispose?.();
      }
      while (arcsGroup.children.length > 0) {
        const ch = arcsGroup.children.pop() as THREE.Object3D;
        (ch as any).geometry?.dispose?.();
      }
      const pulseMeshes: { mesh: THREE.Mesh; baseScale: number; phase: number; speed: number }[] = [];
      const arcParticles: { mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; speed: number; t: number }[] = [];

      const { origin: orig, countries: list, tradeArcs: arcs, viewMode: vMode, selectedIso3: selIso } = stateRef.current;

      // Origin Beacon
      const origPos = latLngToVec3(orig.lat, orig.lng, EARTH_RADIUS * 1.006);
      const origPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.11, 0.11),
        new THREE.MeshBasicMaterial({ map: haloBlue, transparent: true, depthWrite: false, side: THREE.DoubleSide })
      );
      origPlane.position.copy(origPos);
      origPlane.lookAt(origPos.clone().multiplyScalar(2));
      overlaysGroup.add(origPlane);

      // Country Score Halos, Genuine Gap Halos & News Impact Pulses
      list.forEach((c, idx) => {
        const pos = latLngToVec3(c.lat, c.lng, EARTH_RADIUS * 1.005);
        const sc = c.score ?? 50;
        const haloScale = 0.08 + (sc / 100) * 0.08;
        const haloMap = c.has_genuine_gap ? haloTeal : sc >= 70 ? haloBlue : haloAmber;

        const heat = new THREE.Mesh(
          new THREE.PlaneGeometry(haloScale, haloScale),
          new THREE.MeshBasicMaterial({
            map: haloMap,
            transparent: true,
            opacity: 0.42 + (sc / 100) * 0.38,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        heat.position.copy(pos);
        heat.lookAt(pos.clone().multiplyScalar(2));
        overlaysGroup.add(heat);

        // Centroid Core Pin
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(selIso === c.iso3 ? 0.014 : 0.01, 12, 12),
          new THREE.MeshBasicMaterial({
            color: c.has_genuine_gap ? 0x14b8a6 : c.news_pulse === "red" ? 0xef4444 : 0x38bdf8,
          })
        );
        dot.position.copy(pos);
        overlaysGroup.add(dot);

        // Genuine Supply Gap OR News Impact Pulsing Ring
        const ringColor = c.news_pulse === "red" ? 0xc84f55 : c.has_genuine_gap ? 0x14b8a6 : 0xd69b36;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.014, 0.02, 24),
          new THREE.MeshBasicMaterial({
            color: ringColor,
            transparent: true,
            opacity: 0.72,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        ring.position.copy(latLngToVec3(c.lat, c.lng, EARTH_RADIUS * 1.0065));
        ring.lookAt(ring.position.clone().multiplyScalar(2));
        overlaysGroup.add(ring);
        pulseMeshes.push({
          mesh: ring,
          baseScale: c.has_genuine_gap ? 1.45 : 1.15,
          phase: idx * 0.65,
          speed: c.news_pulse === "red" ? 2.4 : 1.5,
        });
      });

      // Trade Flow & Logistics Route Great-Circle Arcs
      arcs.forEach((arc, idx) => {
        const start = latLngToVec3(arc.from_lat, arc.from_lng, EARTH_RADIUS * 1.004);
        const end = latLngToVec3(arc.to_lat, arc.to_lng, EARTH_RADIUS * 1.004);
        const dist = start.distanceTo(end);
        const mid = start.clone().add(end).multiplyScalar(0.5).normalize().multiplyScalar(EARTH_RADIUS + 0.12 + dist * 0.22);
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const pts = curve.getPoints(48);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);

        const isRouteHighlight = vMode === "routes" || arc.to_iso3 === selIso;
        const arcColor = arc.to_iso3 === selIso ? 0x14b8a6 : arc.line_style === "solid" ? 0x22c55e : 0x38bdf8;
        let line: THREE.Line;
        if (arc.line_style === "dashed" || arc.line_style === "dotted") {
          const mat = new THREE.LineDashedMaterial({
            color: arcColor,
            dashSize: arc.line_style === "dotted" ? 0.018 : 0.045,
            gapSize: arc.line_style === "dotted" ? 0.022 : 0.025,
            transparent: true,
            opacity: isRouteHighlight ? 0.92 : 0.48,
          });
          line = new THREE.Line(geo, mat);
          line.computeLineDistances();
        } else {
          const mat = new THREE.LineBasicMaterial({
            color: arcColor,
            transparent: true,
            opacity: isRouteHighlight ? 0.95 : 0.55,
          });
          line = new THREE.Line(geo, mat);
        }
        arcsGroup.add(line);

        // Moving trade flow photon
        if (!reducedMotion) {
          const pMesh = new THREE.Mesh(
            new THREE.SphereGeometry(isRouteHighlight ? 0.011 : 0.0075, 8, 8),
            new THREE.MeshBasicMaterial({ color: arc.to_iso3 === selIso ? 0xffffff : 0x5eead4 })
          );
          arcsGroup.add(pMesh);
          arcParticles.push({
            mesh: pMesh,
            curve,
            speed: 0.18 + ((arc.score ?? 60) / 100) * 0.14,
            t: (idx * 0.19) % 1.0,
          });
        }
      });

      sceneRefs.current.pulseMeshes = pulseMeshes;
      sceneRefs.current.arcParticles = arcParticles;
    };

    sceneRefs.current.rebuildDynamicOverlays = rebuildDynamicOverlays;
    rebuildDynamicOverlays();

    // Smooth camera fly-to helper
    let flyAnim: {
      startTheta: number;
      startPhi: number;
      startRad: number;
      endTheta: number;
      endPhi: number;
      endRad: number;
      progress: number;
    } | null = null;

    sceneRefs.current.flyToLatLng = (lat: number, lng: number, dist = 2.15) => {
      const targetPos = latLngToVec3(lat, lng, 1.0);
      const endPhi = Math.acos(Math.max(-0.96, Math.min(0.96, targetPos.y)));
      const endTheta = Math.atan2(targetPos.z, targetPos.x);
      flyAnim = {
        startTheta: camSpherical.theta,
        startPhi: camSpherical.phi,
        startRad: camSpherical.radius,
        endTheta,
        endPhi,
        endRad: dist,
        progress: 0,
      };
    };

    // Pointer Interaction (Drag orbit + Wheel zoom + <150ms Hover Peek Raycast + Click Select)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let isDragging = false;
    let movedDist = 0;
    let lastPtr = { x: 0, y: 0 };
    let isHoveringEarth = false;
    let hoverTimer: number | null = null;

    const hitTestEarth = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      if (hits.length === 0) return null;
      const { lat, lng } = vec3ToLatLng(hits[0].point);
      const poly = findCountryAtLatLng(lat, lng, polygonsRef.current);
      if (poly) return { iso3: poly.iso3, name: poly.name };

      // Fallback nearest centroid check within 5 degrees
      let nearest: CountrySummaryMarker | null = null;
      let bestD = 36;
      for (const c of stateRef.current.countries) {
        const d = (c.lat - lat) ** 2 + (c.lng - lng) ** 2;
        if (d < bestD) {
          bestD = d;
          nearest = c;
        }
      }
      return nearest ? { iso3: nearest.iso3, name: nearest.name } : null;
    };

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      movedDist = 0;
      flyAnim = null;
      lastPtr = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isDragging) {
        const dx = e.clientX - lastPtr.x;
        const dy = e.clientY - lastPtr.y;
        movedDist += Math.hypot(dx, dy);
        camSpherical.theta -= dx * 0.0048;
        camSpherical.phi = Math.max(0.28, Math.min(Math.PI - 0.28, camSpherical.phi - dy * 0.0048));
        lastPtr = { x: e.clientX, y: e.clientY };
        updateCameraFromSpherical();
        callbacksRef.current.onHoverCountry(null, null, null);
        return;
      }

      if (hoverTimer) window.clearTimeout(hoverTimer);
      const cx = e.clientX;
      const cy = e.clientY;
      hoverTimer = window.setTimeout(() => {
        const hit = hitTestEarth(cx, cy);
        isHoveringEarth = Boolean(hit);
        if (hit) {
          renderer.domElement.style.cursor = "pointer";
          callbacksRef.current.onHoverCountry(hit.iso3, hit.name, { x: cx, y: cy });
        } else {
          renderer.domElement.style.cursor = "grab";
          callbacksRef.current.onHoverCountry(null, null, null);
        }
      }, 45);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isDragging && movedDist < 6) {
        const hit = hitTestEarth(e.clientX, e.clientY);
        if (hit) {
          callbacksRef.current.onSelectCountry(hit.iso3, hit.name);
        }
      }
      isDragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      flyAnim = null;
      camSpherical.radius = Math.max(1.55, Math.min(4.2, camSpherical.radius + e.deltaY * 0.0014));
      updateCameraFromSpherical();
    };

    const domEl = renderer.domElement;
    domEl.style.cursor = "grab";
    domEl.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    domEl.addEventListener("wheel", onWheel, { passive: false });

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    // Pause WebGL render loop cleanly when tab is hidden
    let hidden = document.hidden;
    const onVis = () => {
      hidden = document.hidden;
    };
    document.addEventListener("visibilitychange", onVis);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (hidden) return;
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;

      if (flyAnim) {
        flyAnim.progress = Math.min(1, flyAnim.progress + dt * 1.85);
        const ease = 1 - Math.pow(1 - flyAnim.progress, 3);
        let dTheta = flyAnim.endTheta - flyAnim.startTheta;
        while (dTheta > Math.PI) dTheta -= Math.PI * 2;
        while (dTheta < -Math.PI) dTheta += Math.PI * 2;
        camSpherical.theta = flyAnim.startTheta + dTheta * ease;
        camSpherical.phi = flyAnim.startPhi + (flyAnim.endPhi - flyAnim.startPhi) * ease;
        camSpherical.radius = flyAnim.startRad + (flyAnim.endRad - flyAnim.startRad) * ease;
        updateCameraFromSpherical();
        if (flyAnim.progress >= 1) flyAnim = null;
      } else if (
        stateRef.current.config.autoRotate &&
        !isDragging &&
        !isHoveringEarth &&
        !stateRef.current.selectedIso3 &&
        !reducedMotion
      ) {
        camSpherical.theta += dt * 0.045;
        updateCameraFromSpherical();
      }

      if (cloudsMesh.visible && !reducedMotion) {
        cloudsMesh.rotation.y += dt * 0.012;
      }

      // Pulse halos & animate trade particles
      for (const pm of sceneRefs.current.pulseMeshes || []) {
        const s = 1.0 + Math.sin(elapsed * pm.speed + pm.phase) * 0.35 * pm.baseScale;
        pm.mesh.scale.set(s, s, 1);
      }
      for (const ap of sceneRefs.current.arcParticles || []) {
        ap.t = (ap.t + dt * ap.speed) % 1.0;
        ap.mesh.position.copy(ap.curve.getPoint(ap.t));
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (hoverTimer) window.clearTimeout(hoverTimer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", onResize);
      domEl.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      domEl.removeEventListener("wheel", onWheel);
      renderer.dispose();
    };
  }, [numIdToIso3]);

  // Sync shader uniforms, borders, clouds, analysis grid, and starfield on config/theme/month change
  useEffect(() => {
    const refs = sceneRefs.current;
    if (refs.earthMat) {
      refs.earthMat.uniforms.uSunDir.value = computeSunDirection(
        month,
        config.solarMode,
        refs.camera?.position
      );
      refs.earthMat.uniforms.uShowNight.value = config.showNightLights ? 1.0 : 0.0;
      refs.earthMat.uniforms.uSeasonPhase.value = Math.sin(((month - 1) / 11) * Math.PI * 2);
    }
    if (refs.cloudsMesh) refs.cloudsMesh.visible = config.showClouds;
    if (refs.bordersGroup) refs.bordersGroup.visible = config.showBorders;
    if (refs.gridGroup) refs.gridGroup.visible = config.showAnalysisGrid;
    if (refs.starsPoints) {
      (refs.starsPoints.material as THREE.PointsMaterial).opacity = theme === "dark" ? 0.9 : 0.14;
    }
  }, [config, month, theme]);

  // Rebuild dynamic overlays & fly to country when data or selection changes
  useEffect(() => {
    sceneRefs.current.rebuildDynamicOverlays?.();
    sceneRefs.current.rebuildHighlight?.();
  }, [countries, tradeArcs, origin, viewMode, selectedIso3]);

  useEffect(() => {
    sceneRefs.current.rebuildHighlight?.();
  }, [hoveredIso3, selectedIso3]);

  useEffect(() => {
    if (!selectedIso3) return;
    const match = countries.find((c) => c.iso3 === selectedIso3);
    if (match) {
      sceneRefs.current.flyToLatLng?.(match.lat, match.lng, 2.08);
    }
  }, [selectedIso3, countries]);

  return (
    <div className="relative h-full w-full select-none">
      <div ref={mountRef} className="h-full w-full" aria-label="Interactive Photorealistic 3D Trade Earth" />

      {loadingStage && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="tc-chip bg-[#0B1628]/80 px-4 py-2 text-xs font-medium text-white backdrop-blur-md border border-white/15">
            {loadingStage}
          </div>
        </div>
      )}

      {/* Subtle Earth Resolution / Engine Pill */}
      <div
        className={`pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 hidden md:flex items-center gap-2 rounded-full px-3 py-1 text-[10px] font-mono backdrop-blur-md border ${
          theme === "dark"
            ? "bg-black/40 border-white/10 text-white/65"
            : "bg-white/65 border-[var(--tc-border)] text-[var(--tc-ink-muted)]"
        }`}
      >
        <span>NASA Blue &amp; Black Marble · {tierLabel}</span>
        <span>·</span>
        <span>FOV 40°</span>
        {config.solarMode === "utc" && <span>· UTC Terminator</span>}
      </div>
    </div>
  );
}
