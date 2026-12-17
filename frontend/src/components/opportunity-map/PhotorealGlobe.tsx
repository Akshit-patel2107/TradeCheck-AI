"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Maximize2, Minimize2, Minus, Plus, RotateCcw } from "lucide-react";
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
  expandedStage: boolean;
  onToggleExpandStage: () => void;
  leftInsetPx?: number;
  rightInsetPx?: number;
  onHoverCountry: (iso3OrNull: string | null, nameHint: string | null, coords: { x: number; y: number } | null) => void;
  onSelectCountry: (iso3OrId: string, nameHint?: string) => void;
  onWebglUnavailable: () => void;
}

interface ParsedPolygon {
  id: string;
  name: string;
  iso3: string;
  bbox: [number, number, number, number];
  rings: number[][][];
}

const EARTH_RADIUS = 1.0;
const MIN_RADIUS = 1.52;
const MAX_RADIUS = 5.05;
const DEFAULT_RADIUS = 3.65;
const DEFAULT_FOV = 40;
const MIN_FOV = 32;
const MAX_FOV = 48;

function getResponsiveDefaultRadius(heightPx: number): number {
  if (heightPx > 0 && heightPx < 820) return 3.88;
  if (heightPx > 1000) return 3.48;
  return DEFAULT_RADIUS;
}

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
    if (Math.abs(xi - xj) > 180) continue;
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
  const sunLng = (12 - utcHours) * 15;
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
  expandedStage,
  onToggleExpandStage,
  leftInsetPx = 0,
  rightInsetPx = 0,
  onHoverCountry,
  onSelectCountry,
  onWebglUnavailable,
}: PhotorealGlobeProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [tierLabel, setTierLabel] = useState<string>("2K");
  const [loadingStage, setLoadingStage] = useState<string>("Initializing NASA Earth...");
  const [isDraggingUI, setIsDraggingUI] = useState(false);

  const polygonsRef = useRef<ParsedPolygon[]>([]);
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
    leftInsetPx,
    rightInsetPx,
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
    leftInsetPx,
    rightInsetPx,
  };

  const sceneRefs = useRef<{
    earthMat?: THREE.ShaderMaterial;
    atmosMat?: THREE.ShaderMaterial;
    cloudsMesh?: THREE.Mesh;
    bordersGroup?: THREE.Group;
    highlightGroup?: THREE.Group;
    overlaysGroup?: THREE.Group;
    arcsGroup?: THREE.Group;
    gridGroup?: THREE.Group;
    starsPoints?: THREE.Points;
    camera?: THREE.PerspectiveCamera;
    camSpherical?: { theta: number; phi: number; radius: number; targetRadius: number; targetFov: number };
    pulseMeshes?: { mesh: THREE.Mesh; baseScale: number; phase: number; speed: number }[];
    arcParticles?: { mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; speed: number; t: number }[];
    rebuildDynamicOverlays?: () => void;
    rebuildHighlight?: () => void;
    flyToLatLng?: (lat: number, lng: number, dist?: number) => void;
    zoomBy?: (deltaRadius: number) => void;
    resetFit?: () => void;
  }>({});

  useEffect(() => {
    const container = mountRef.current;
    const stageEl = stageRef.current;
    if (!container || !stageEl) return;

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
      width >= 900 && maxTexSize >= 8192
        ? "8k"
        : width >= 640 && maxTexSize >= 4096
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

    const loadedTextures: THREE.Texture[] = [];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const domEl = renderer.domElement;
    domEl.style.touchAction = "none";
    domEl.style.overscrollBehavior = "none";
    domEl.style.userSelect = "none";
    domEl.style.display = "block";
    domEl.style.width = "100%";
    domEl.style.height = "100%";

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      DEFAULT_FOV,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    const initRadius = getResponsiveDefaultRadius(container.clientHeight || window.innerHeight);
    const camSpherical = {
      theta: 1.38,
      phi: 1.12,
      radius: initRadius,
      targetRadius: initRadius,
      targetFov: DEFAULT_FOV,
    };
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
    const starCount = 1600;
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
      opacity: 0.78,
      depthWrite: false,
    });
    const starsPoints = new THREE.Points(starGeo, starMat);
    scene.add(starsPoints);
    sceneRefs.current.starsPoints = starsPoints;

    const texLoader = new THREE.TextureLoader();
    const loadTex = (url: string, srgb = false) =>
      new Promise<THREE.Texture>((resolve) => {
        texLoader.load(
          url,
          (t) => {
            t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            loadedTextures.push(t);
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
        uPorcelain: { value: stateRef.current.theme === "light" ? 1.0 : 0.0 },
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
        uniform float uPorcelain;
        uniform float uSeasonPhase;

        varying vec2 vUv;
        varying vec3 vNormalWorld;
        varying vec3 vWorldPos;

        void main() {
          vec3 dayCol = texture2D(uDayMap, vUv).rgb;
          vec3 nightCol = texture2D(uNightMap, vUv).rgb;
          float specMask = texture2D(uSpecularMap, vUv).r;

          vec2 texel = vec2(1.0 / 2048.0, 1.0 / 1024.0);
          float hL = texture2D(uBumpMap, vUv - vec2(texel.x, 0.0)).r;
          float hR = texture2D(uBumpMap, vUv + vec2(texel.x, 0.0)).r;
          float hD = texture2D(uBumpMap, vUv - vec2(0.0, texel.y)).r;
          float hU = texture2D(uBumpMap, vUv + vec2(0.0, texel.y)).r;
          vec3 bumpOffset = vec3((hL - hR) * 0.28, (hD - hU) * 0.28, 0.0);
          vec3 N = normalize(vNormalWorld + bumpOffset);

          float latFactor = smoothstep(0.45, 0.9, abs(vUv.y - 0.5) * 2.0);
          dayCol = mix(dayCol, dayCol * vec3(1.02 + 0.05 * uSeasonPhase, 1.02, 1.03 - 0.04 * uSeasonPhase), latFactor * 0.45);

          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndl = dot(N, normalize(uSunDir));
          float rim = pow(1.0 - max(dot(normalize(vNormalWorld), V), 0.0), 3.1);

          if (uPorcelain > 0.5) {
            // Vivid Natural 8K NASA Blue Marble with rich deep-teal oceans, crisp tan/green landmass relief & cyan Fresnel rim
            float isOcean = smoothstep(0.28, 0.62, specMask);
            vec3 boosted = pow(max(dayCol, vec3(0.01)), vec3(0.88)) * 1.12;
            vec3 deepTealOcean = mix(boosted, vec3(0.06, 0.34, 0.48), 0.38);
            vec3 crispTerrain = boosted * vec3(1.06, 1.04, 0.98) + vec3(0.03, 0.04, 0.02);
            vec3 naturalBase = mix(crispTerrain, deepTealOcean, isOcean);

            vec3 sunLight = normalize(mix(normalize(uSunDir), normalize(V + vec3(0.35, 0.45, 0.25)), 0.48));
            float sunNdl = dot(N, sunLight);
            float dayMix = smoothstep(-0.35, 0.45, sunNdl);
            vec3 H = normalize(sunLight + V);
            float specHi = pow(max(dot(N, H), 0.0), 38.0) * isOcean * max(sunNdl, 0.0) * 0.46;

            vec3 litSide = naturalBase * (0.48 + 0.72 * max(sunNdl, 0.0)) + vec3(0.55, 0.92, 1.0) * specHi;
            vec3 softAmbientSide = naturalBase * 0.46 + vec3(0.03, 0.10, 0.15);
            vec3 col = mix(softAmbientSide, litSide, dayMix);
            vec3 cyanRim = vec3(0.08, 0.76, 0.92);
            col += cyanRim * rim * 0.46;
            gl_FragColor = vec4(col, 1.0);
            return;
          }

          float dayFactor = smoothstep(-0.14, 0.24, ndl);
          float twilight = exp(-pow(ndl * 6.5, 2.0)) * 0.26;
          vec3 twilightCol = vec3(1.0, 0.54, 0.22) * twilight;

          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 42.0) * smoothstep(0.3, 0.75, specMask) * max(ndl, 0.0);
          vec3 oceanGlint = vec3(0.75, 0.90, 1.0) * spec * 0.52;

          vec3 litDay = dayCol * (0.22 + 0.96 * max(ndl, 0.0)) + twilightCol + oceanGlint;
          vec3 darkSide = dayCol * 0.14 + nightCol * (uShowNight > 0.5 ? 1.35 : 0.18);

          vec3 finalCol = mix(darkSide, litDay, dayFactor);
          finalCol += vec3(0.16, 0.52, 0.88) * rim * 0.25;

          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });
    sceneRefs.current.earthMat = earthMat;

    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 96, 64);
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthGroup.add(earthMesh);

    const atmosGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.058, 64, 48);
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
          vec3 glow = vec3(0.20, 0.65, 0.96) * clamp(fresnel, 0.0, 1.0) * sunSide * 0.95;
          gl_FragColor = vec4(glow, clamp(fresnel * 0.85, 0.0, 0.78));
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    sceneRefs.current.atmosMat = atmosMat;
    const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
    earthGroup.add(atmosMesh);

    const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.012, 64, 48);
    const cloudMat = new THREE.MeshPhongMaterial({
      transparent: true,
      opacity: stateRef.current.config.showClouds && !deferClouds ? 0.34 : 0.0,
      depthWrite: false,
      color: 0xffffff,
    });
    const cloudsMesh = new THREE.Mesh(cloudGeo, cloudMat);
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.25);
    scene.add(ambientLight);
    earthGroup.add(cloudsMesh);
    sceneRefs.current.cloudsMesh = cloudsMesh;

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

    // Optional translucent geodesic analysis grid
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
      new THREE.LineBasicMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.16 })
    );
    gridGroup.add(gridLines);
    gridGroup.visible = stateRef.current.config.showAnalysisGrid;

    // Progressive 2K -> 4K -> 8K NASA Texture Loading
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

    // High-Resolution Natural Earth Country Borders + Spatial Lookup
    (async () => {
      try {
        let resp = await fetch("/assets/globe/countries-50m.json");
        if (!resp.ok) resp = await fetch("/assets/globe/countries-110m.json");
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
          const bMat = new THREE.LineBasicMaterial({
            color: stateRef.current.theme === "light" ? 0xe0f2fe : 0xbae6fd,
            transparent: true,
            opacity: stateRef.current.theme === "light" ? 0.34 : 0.26,
          });
          bordersGroup.add(new THREE.LineSegments(bGeo, bMat));
          bordersGroup.visible = stateRef.current.config.showBorders;
          sceneRefs.current.rebuildHighlight?.();
        }
      } catch {
        // graceful no-op
      }
    })();

    const haloTeal = makeRadialHaloTexture("#0D9488");
    const haloIndigo = makeRadialHaloTexture("#4F46E5");
    const haloCyan = makeRadialHaloTexture("#06B6D4");
    loadedTextures.push(haloTeal, haloIndigo, haloCyan);

    const disposeGroupChildren = (grp: THREE.Group) => {
      while (grp.children.length > 0) {
        const ch = grp.children.pop() as any;
        ch.geometry?.dispose?.();
        if (Array.isArray(ch.material)) ch.material.forEach((m: any) => m?.dispose?.());
        else ch.material?.dispose?.();
      }
    };

    const rebuildHighlight = () => {
      disposeGroupChildren(highlightGroup);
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
          opacity: isSel ? 0.96 : 0.72,
        });
        highlightGroup.add(new THREE.LineSegments(geo, mat));
      }
    };
    sceneRefs.current.rebuildHighlight = rebuildHighlight;

    const rebuildDynamicOverlays = () => {
      disposeGroupChildren(overlaysGroup);
      disposeGroupChildren(arcsGroup);

      const pulseMeshes: { mesh: THREE.Mesh; baseScale: number; phase: number; speed: number }[] = [];
      const arcParticles: { mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; speed: number; t: number }[] = [];
      const { origin: orig, countries: list, tradeArcs: arcs, viewMode: vMode, selectedIso3: selIso } = stateRef.current;

      const origPos = latLngToVec3(orig.lat, orig.lng, EARTH_RADIUS * 1.006);
      const origPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.11, 0.11),
        new THREE.MeshBasicMaterial({ map: haloIndigo, transparent: true, depthWrite: false, side: THREE.DoubleSide })
      );
      origPlane.position.copy(origPos);
      origPlane.lookAt(origPos.clone().multiplyScalar(2));
      overlaysGroup.add(origPlane);

      const origCore = new THREE.Mesh(
        new THREE.CircleGeometry(0.014, 24),
        new THREE.MeshBasicMaterial({ color: 0x4f46e5, side: THREE.DoubleSide })
      );
      origCore.position.copy(latLngToVec3(orig.lat, orig.lng, EARTH_RADIUS * 1.0072));
      origCore.lookAt(origCore.position.clone().multiplyScalar(2));
      overlaysGroup.add(origCore);

      list.forEach((c, idx) => {
        const pos = latLngToVec3(c.lat, c.lng, EARTH_RADIUS * 1.005);
        const sc = c.score ?? 50;
        const haloScale = 0.08 + (sc / 100) * 0.08;
        const haloMap = c.has_genuine_gap ? haloCyan : sc >= 70 ? haloTeal : haloIndigo;

        const heat = new THREE.Mesh(
          new THREE.PlaneGeometry(haloScale, haloScale),
          new THREE.MeshBasicMaterial({
            map: haloMap,
            transparent: true,
            opacity: 0.45 + (sc / 100) * 0.35,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        heat.position.copy(pos);
        heat.lookAt(pos.clone().multiplyScalar(2));
        overlaysGroup.add(heat);

        const pinColor = c.news_pulse === "red" ? 0xe11d48 : c.has_genuine_gap ? 0x06b6d4 : 0x4f46e5;
        const coreDisc = new THREE.Mesh(
          new THREE.CircleGeometry(selIso === c.iso3 ? 0.0135 : 0.0105, 22),
          new THREE.MeshBasicMaterial({ color: pinColor, side: THREE.DoubleSide })
        );
        coreDisc.position.copy(latLngToVec3(c.lat, c.lng, EARTH_RADIUS * 1.007));
        coreDisc.lookAt(coreDisc.position.clone().multiplyScalar(2));
        overlaysGroup.add(coreDisc);

        const whiteInnerRing = new THREE.Mesh(
          new THREE.RingGeometry(selIso === c.iso3 ? 0.0135 : 0.0105, selIso === c.iso3 ? 0.0195 : 0.0155, 24),
          new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
        );
        whiteInnerRing.position.copy(latLngToVec3(c.lat, c.lng, EARTH_RADIUS * 1.0072));
        whiteInnerRing.lookAt(whiteInnerRing.position.clone().multiplyScalar(2));
        overlaysGroup.add(whiteInnerRing);

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.0195, 0.025, 24),
          new THREE.MeshBasicMaterial({
            color: pinColor,
            transparent: true,
            opacity: 0.72,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        ring.position.copy(latLngToVec3(c.lat, c.lng, EARTH_RADIUS * 1.0068));
        ring.lookAt(ring.position.clone().multiplyScalar(2));
        overlaysGroup.add(ring);
        pulseMeshes.push({
          mesh: ring,
          baseScale: c.has_genuine_gap ? 1.45 : 1.15,
          phase: idx * 0.65,
          speed: c.news_pulse === "red" ? 2.4 : 1.5,
        });
      });

      arcs.forEach((arc, idx) => {
        const start = latLngToVec3(arc.from_lat, arc.from_lng, EARTH_RADIUS * 1.004);
        const end = latLngToVec3(arc.to_lat, arc.to_lng, EARTH_RADIUS * 1.004);
        const dist = start.distanceTo(end);
        const mid = start.clone().add(end).multiplyScalar(0.5).normalize().multiplyScalar(EARTH_RADIUS + 0.12 + dist * 0.22);
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const pts = curve.getPoints(48);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);

        const isRouteHighlight = vMode === "routes" || arc.to_iso3 === selIso;
        const arcColor = arc.to_iso3 === selIso ? 0x0d9488 : arc.line_style === "solid" ? 0x4f46e5 : 0x06b6d4;
        let line: THREE.Line;
        if (arc.line_style === "dashed" || arc.line_style === "dotted") {
          const mat = new THREE.LineDashedMaterial({
            color: arcColor,
            dashSize: arc.line_style === "dotted" ? 0.018 : 0.045,
            gapSize: arc.line_style === "dotted" ? 0.022 : 0.025,
            transparent: true,
            opacity: isRouteHighlight ? 0.94 : 0.54,
          });
          line = new THREE.Line(geo, mat);
          line.computeLineDistances();
        } else {
          const mat = new THREE.LineBasicMaterial({
            color: arcColor,
            transparent: true,
            opacity: isRouteHighlight ? 0.95 : 0.6,
          });
          line = new THREE.Line(geo, mat);
        }
        arcsGroup.add(line);

        if (!reducedMotion) {
          const pMesh = new THREE.Mesh(
            new THREE.SphereGeometry(isRouteHighlight ? 0.011 : 0.0075, 8, 8),
            new THREE.MeshBasicMaterial({ color: arc.to_iso3 === selIso ? 0x0f1d33 : 0x06b6d4 })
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

    let flyAnim: {
      startTheta: number;
      startPhi: number;
      startRad: number;
      endTheta: number;
      endPhi: number;
      endRad: number;
      progress: number;
    } | null = null;

    sceneRefs.current.flyToLatLng = (lat: number, lng: number, dist?: number) => {
      const targetPos = latLngToVec3(lat, lng, 1.0);
      const endPhi = Math.acos(Math.max(-0.96, Math.min(0.96, targetPos.y)));
      const endTheta = Math.atan2(targetPos.z, targetPos.x);
      const safeDist = dist ?? getResponsiveDefaultRadius(container.clientHeight || window.innerHeight);
      camSpherical.targetRadius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, safeDist));
      flyAnim = {
        startTheta: camSpherical.theta,
        startPhi: camSpherical.phi,
        startRad: camSpherical.radius,
        endTheta,
        endPhi,
        endRad: camSpherical.targetRadius,
        progress: 0,
      };
    };

    sceneRefs.current.zoomBy = (delta: number) => {
      flyAnim = null;
      camSpherical.targetRadius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, camSpherical.targetRadius + delta));
      const tNorm = (camSpherical.targetRadius - MIN_RADIUS) / (MAX_RADIUS - MIN_RADIUS);
      camSpherical.targetFov = MIN_FOV + tNorm * (MAX_FOV - MIN_FOV);
    };

    sceneRefs.current.resetFit = () => {
      flyAnim = null;
      const fitRad = getResponsiveDefaultRadius(container.clientHeight || window.innerHeight);
      camSpherical.targetRadius = fitRad;
      camSpherical.targetFov = DEFAULT_FOV;
      flyAnim = {
        startTheta: camSpherical.theta,
        startPhi: camSpherical.phi,
        startRad: camSpherical.radius,
        endTheta: 1.38,
        endPhi: 1.12,
        endRad: fitRad,
        progress: 0,
      };
    };

    // Raycast helper (hover throttled + tap-end only on pointerup!)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const hitTestEarth = (clientX: number, clientY: number) => {
      const rect = domEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      if (hits.length === 0) return null;
      const { lat, lng } = vec3ToLatLng(hits[0].point);
      const poly = findCountryAtLatLng(lat, lng, polygonsRef.current);
      if (poly) return { iso3: poly.iso3, name: poly.name };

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

    // Pointer Events Physics (PointerCapture + 5px deadzone + Two-Finger Pinch Zoom + Inertia Damping)
    const activePointers = new Map<number, { x: number; y: number }>();
    let isDragging = false;
    let movedDist = 0;
    let velTheta = 0;
    let velPhi = 0;
    let prevPinchDist: number | null = null;
    let isHoveringEarth = false;
    let lastHoverCheck = 0;
    let hoverTimer: number | null = null;
    let lastTapTime = 0;

    const getPinchDist = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return null;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) return; // never initiate drag on right-click
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        domEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic test pointer events
      }
      flyAnim = null;
      if (activePointers.size === 1) {
        isDragging = true;
        movedDist = 0;
        velTheta = 0;
        velPhi = 0;
        setIsDraggingUI(true);
      } else if (activePointers.size === 2) {
        prevPinchDist = getPinchDist();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        const prev = activePointers.get(e.pointerId)!;
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size >= 2) {
          const dist = getPinchDist();
          if (dist !== null && prevPinchDist !== null) {
            const deltaPinch = prevPinchDist - dist;
            sceneRefs.current.zoomBy?.(deltaPinch * 0.0085);
          }
          prevPinchDist = dist;
          callbacksRef.current.onHoverCountry(null, null, null);
          return;
        }

        if (isDragging) {
          movedDist += Math.hypot(dx, dy);
          if (movedDist >= 5) {
            const rotScale = 0.0046 * (camSpherical.radius / DEFAULT_RADIUS);
            const dTheta = -dx * rotScale;
            const dPhi = -dy * rotScale;
            camSpherical.theta += dTheta;
            camSpherical.phi = Math.max(0.22, Math.min(Math.PI - 0.22, camSpherical.phi + dPhi));
            velTheta = dTheta * 38;
            velPhi = dPhi * 38;
            updateCameraFromSpherical();
            callbacksRef.current.onHoverCountry(null, null, null);
          }
          return;
        }
      }

      // Throttled pointer hover peek (only when idle & not dragging, >= 95ms apart)
      const now = performance.now();
      if (now - lastHoverCheck < 95) return;
      lastHoverCheck = now;
      if (hoverTimer) window.clearTimeout(hoverTimer);
      const cx = e.clientX;
      const cy = e.clientY;
      hoverTimer = window.setTimeout(() => {
        if (isDragging) return;
        const hit = hitTestEarth(cx, cy);
        isHoveringEarth = Boolean(hit);
        if (hit) {
          callbacksRef.current.onHoverCountry(hit.iso3, hit.name, { x: cx, y: cy });
        } else {
          callbacksRef.current.onHoverCountry(null, null, null);
        }
      }, 40);
    };

    const onPointerUpOrCancel = (e: PointerEvent) => {
      const wasTracked = activePointers.has(e.pointerId);
      activePointers.delete(e.pointerId);
      try {
        if (domEl.hasPointerCapture(e.pointerId)) domEl.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (activePointers.size < 2) prevPinchDist = null;

      if (wasTracked && isDragging && activePointers.size === 0) {
        isDragging = false;
        setIsDraggingUI(false);

        // Strict 5px deadzone: raycast strictly on clean tap-end!
        if (movedDist < 5 && e.type === "pointerup") {
          const nowTap = performance.now();
          if (nowTap - lastTapTime < 280) {
            sceneRefs.current.resetFit?.();
            lastTapTime = 0;
            return;
          }
          lastTapTime = nowTap;
          const hit = hitTestEarth(e.clientX, e.clientY);
          if (hit) {
            callbacksRef.current.onSelectCountry(hit.iso3, hit.name);
          }
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // Trackpad pinch-to-zoom arrives with ctrlKey; precision 2-finger trackpad pan arrives with deltaX or small pixel deltas
      if (e.ctrlKey || e.metaKey) {
        sceneRefs.current.zoomBy?.(e.deltaY * 0.008);
        return;
      }
      if (Math.abs(e.deltaX) > 0.5 || (e.deltaMode === 0 && Math.abs(e.deltaY) < 42)) {
        flyAnim = null;
        const rotScale = 0.0032 * (camSpherical.radius / DEFAULT_RADIUS);
        const dTheta = -e.deltaX * rotScale;
        const dPhi = -e.deltaY * rotScale;
        camSpherical.theta += dTheta;
        camSpherical.phi = Math.max(0.22, Math.min(Math.PI - 0.22, camSpherical.phi + dPhi));
        velTheta = dTheta * 22;
        velPhi = dPhi * 22;
        updateCameraFromSpherical();
        callbacksRef.current.onHoverCountry(null, null, null);
        return;
      }
      sceneRefs.current.zoomBy?.(e.deltaY * 0.0016);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (isDragging || movedDist >= 5) e.preventDefault();
    };

    const onDoubleClick = () => {
      sceneRefs.current.resetFit?.();
    };

    domEl.addEventListener("pointerdown", onPointerDown);
    domEl.addEventListener("pointermove", onPointerMove);
    domEl.addEventListener("pointerup", onPointerUpOrCancel);
    domEl.addEventListener("pointercancel", onPointerUpOrCancel);
    domEl.addEventListener("wheel", onWheel, { passive: false });
    domEl.addEventListener("contextmenu", onContextMenu);
    domEl.addEventListener("dblclick", onDoubleClick);

    // ResizeObserver (throttled via RAF)
    let curLeftInset = stateRef.current.leftInsetPx;
    let curRightInset = stateRef.current.rightInsetPx;
    let lastAppliedViewOffsetX = 0;

    const applyCameraFrustumOffset = (w: number, h: number) => {
      const openW = Math.max(240, w - curLeftInset - curRightInset);
      const centerX = curLeftInset + openW * 0.5;
      const offsetX = w * 0.5 - centerX;
      if (Math.abs(offsetX) < 0.35 && curLeftInset < 0.5 && curRightInset < 0.5) {
        if (Math.abs(lastAppliedViewOffsetX) >= 0.35) {
          camera.clearViewOffset();
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          lastAppliedViewOffsetX = 0;
        }
        return;
      }
      if (Math.abs(offsetX - lastAppliedViewOffsetX) > 0.25) {
        camera.setViewOffset(w, h, offsetX, 0, w, h);
        lastAppliedViewOffsetX = offsetX;
      }
    };

    applyCameraFrustumOffset(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));

    let resizeRaf = 0;
    const resizeObs = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        if (!container) return;
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        camera.aspect = w / h;
        lastAppliedViewOffsetX = Number.NaN;
        applyCameraFrustumOffset(w, h);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
    });
    resizeObs.observe(container);

    // Pause WebGL render loop when hidden or scrolled offscreen
    let isTabHidden = document.hidden;
    let isOffscreen = false;
    const onVis = () => {
      isTabHidden = document.hidden;
    };
    document.addEventListener("visibilitychange", onVis);

    const io = new IntersectionObserver(
      (entries) => {
        isOffscreen = !entries[0]?.isIntersecting;
      },
      { threshold: 0.05 }
    );
    io.observe(stageEl);

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      if (isTabHidden || isOffscreen) return;
      elapsed += dt;

      // Smooth exponential frustum offset, zoom & FOV interpolation
      const zoomLerp = 1 - Math.exp(-10 * dt);
      const targetL = stateRef.current.leftInsetPx;
      const targetR = stateRef.current.rightInsetPx;
      if (Math.abs(curLeftInset - targetL) > 0.25 || Math.abs(curRightInset - targetR) > 0.25) {
        curLeftInset += (targetL - curLeftInset) * zoomLerp;
        curRightInset += (targetR - curRightInset) * zoomLerp;
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        applyCameraFrustumOffset(w, h);
      }

      camSpherical.radius += (camSpherical.targetRadius - camSpherical.radius) * zoomLerp;
      if (Math.abs(camera.fov - camSpherical.targetFov) > 0.02) {
        camera.fov += (camSpherical.targetFov - camera.fov) * zoomLerp;
        camera.updateProjectionMatrix();
      }

      if (flyAnim) {
        flyAnim.progress = Math.min(1, flyAnim.progress + dt * 1.9);
        const ease = 1 - Math.pow(1 - flyAnim.progress, 3);
        let dTheta = flyAnim.endTheta - flyAnim.startTheta;
        while (dTheta > Math.PI) dTheta -= Math.PI * 2;
        while (dTheta < -Math.PI) dTheta += Math.PI * 2;
        camSpherical.theta = flyAnim.startTheta + dTheta * ease;
        camSpherical.phi = flyAnim.startPhi + (flyAnim.endPhi - flyAnim.startPhi) * ease;
        camSpherical.radius = flyAnim.startRad + (flyAnim.endRad - flyAnim.startRad) * ease;
        if (flyAnim.progress >= 1) flyAnim = null;
      } else if (!isDragging) {
        // Exponential inertia decay
        if (Math.abs(velTheta) > 0.0004 || Math.abs(velPhi) > 0.0004) {
          camSpherical.theta += velTheta * dt;
          camSpherical.phi = Math.max(0.22, Math.min(Math.PI - 0.22, camSpherical.phi + velPhi * dt));
          const damp = Math.exp(-7.5 * dt);
          velTheta *= damp;
          velPhi *= damp;
        } else if (
          stateRef.current.config.autoRotate &&
          !isHoveringEarth &&
          !stateRef.current.selectedIso3 &&
          !reducedMotion
        ) {
          camSpherical.theta += dt * 0.045;
        }
      }

      updateCameraFromSpherical();

      if (cloudsMesh.visible && !reducedMotion) {
        cloudsMesh.rotation.y += dt * 0.012;
      }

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
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (hoverTimer) window.clearTimeout(hoverTimer);
      io.disconnect();
      resizeObs.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      domEl.removeEventListener("pointerdown", onPointerDown);
      domEl.removeEventListener("pointermove", onPointerMove);
      domEl.removeEventListener("pointerup", onPointerUpOrCancel);
      domEl.removeEventListener("pointercancel", onPointerUpOrCancel);
      domEl.removeEventListener("wheel", onWheel);
      domEl.removeEventListener("contextmenu", onContextMenu);
      domEl.removeEventListener("dblclick", onDoubleClick);

      disposeGroupChildren(bordersGroup);
      disposeGroupChildren(highlightGroup);
      disposeGroupChildren(overlaysGroup);
      disposeGroupChildren(arcsGroup);
      disposeGroupChildren(gridGroup);
      earthGeo.dispose();
      earthMat.dispose();
      atmosGeo.dispose();
      atmosMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      loadedTextures.forEach((t) => t.dispose());
      renderer.dispose();
    };
  }, [numIdToIso3]);

  useEffect(() => {
    const refs = sceneRefs.current;
    if (refs.earthMat) {
      const sun = computeSunDirection(month, config.solarMode, refs.camera?.position);
      refs.earthMat.uniforms.uSunDir.value = sun;
      if (refs.atmosMat) refs.atmosMat.uniforms.uSunDir.value = sun;
      refs.earthMat.uniforms.uShowNight.value = config.showNightLights ? 1.0 : 0.0;
      refs.earthMat.uniforms.uPorcelain.value = theme === "light" ? 1.0 : 0.0;
      refs.earthMat.uniforms.uSeasonPhase.value = Math.sin(((month - 1) / 11) * Math.PI * 2);
    }
    if (refs.cloudsMesh) refs.cloudsMesh.visible = config.showClouds;
    if (refs.bordersGroup) {
      refs.bordersGroup.visible = config.showBorders;
      refs.bordersGroup.children.forEach((ch: any) => {
        if (ch?.material) {
          ch.material.color?.setHex?.(theme === "light" ? 0xe0f2fe : 0xbae6fd);
          ch.material.opacity = theme === "light" ? 0.34 : 0.26;
        }
      });
    }
    if (refs.gridGroup) refs.gridGroup.visible = config.showAnalysisGrid;
    if (refs.starsPoints) {
      (refs.starsPoints.material as THREE.PointsMaterial).opacity = theme === "dark" ? 0.9 : 0.08;
    }
  }, [config, month, theme]);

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
    if (match && Number.isFinite(match.lat) && Number.isFinite(match.lng)) {
      const h = stageRef.current?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 900);
      sceneRefs.current.flyToLatLng?.(match.lat, match.lng, getResponsiveDefaultRadius(h) - 0.12);
    }
  }, [selectedIso3, countries]);

  return (
    <div
      ref={stageRef}
      className={`relative h-full w-full select-none overflow-hidden transition-colors ${
        theme === "dark"
          ? "bg-[radial-gradient(circle_at_50%_48%,#11223E_0%,#081020_65%,#040812_100%)]"
          : "bg-[radial-gradient(circle_at_50%_48%,#F8FAFC_0%,#EEF2F6_62%,#E2E8F0_100%)]"
      }`}
    >
      <div
        ref={mountRef}
        style={{ touchAction: "none", userSelect: "none" }}
        className={`h-full w-full ${isDraggingUI ? "cursor-grabbing" : "cursor-grab"}`}
        aria-label="Interactive Photorealistic 3D Trade Earth"
      />

      {loadingStage && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="tc-chip bg-[#0F1D33]/85 px-4 py-2 text-xs font-medium text-white backdrop-blur-md border border-white/15">
            {loadingStage}
          </div>
        </div>
      )}

      {/* Vertical Glass Zoom / Reset / Fullscreen Control Rail docked cleanly near Bottom-Right */}
      <div
        role="group"
        aria-label="Globe Scaling Controls"
        style={{ right: `${rightInsetPx > 0 ? rightInsetPx + 14 : 16}px` }}
        className={`pointer-events-auto absolute bottom-[108px] z-20 flex flex-col gap-1 rounded-2xl border p-1.5 backdrop-blur-xl transition-[right] duration-300 ${
          theme === "dark"
            ? "border-white/15 bg-[#0F1D33]/85 text-white shadow-xl"
            : "border-slate-900/10 bg-white/85 text-[#0F1D33] shadow-[0_12px_32px_-8px_rgba(15,29,51,0.12)]"
        }`}
      >
        <button
          type="button"
          onClick={() => sceneRefs.current.zoomBy?.(-0.32)}
          aria-label="Zoom in globe"
          title="Zoom In (+)"
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
            theme === "dark" ? "hover:bg-white/15" : "hover:bg-[#F1EFEA]"
          }`}
          style={{ touchAction: "manipulation" }}
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => sceneRefs.current.zoomBy?.(0.32)}
          aria-label="Zoom out globe"
          title="Zoom Out (-)"
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
            theme === "dark" ? "hover:bg-white/15" : "hover:bg-[#F1EFEA]"
          }`}
          style={{ touchAction: "manipulation" }}
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => sceneRefs.current.resetFit?.()}
          aria-label="Reset globe fit"
          title="Reset Fit (or double-click Earth)"
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
            theme === "dark" ? "hover:bg-white/15" : "hover:bg-[#F1EFEA]"
          }`}
          style={{ touchAction: "manipulation" }}
        >
          <RotateCcw className="h-3.5 w-3.5 text-[#0D9488]" />
        </button>
        <div className={`hidden lg:block my-0.5 h-px ${theme === "dark" ? "bg-white/15" : "bg-[#E6E3DC]"}`} />
        <button
          type="button"
          onClick={onToggleExpandStage}
          aria-label={expandedStage ? "Compact globe stage" : "Expand globe focus view"}
          title={expandedStage ? "Compact Stage" : "Expand Focus View"}
          className={`hidden lg:inline-flex h-9 w-9 items-center justify-center rounded-xl active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488] ${
            theme === "dark" ? "hover:bg-white/15" : "hover:bg-[#F1EFEA]"
          }`}
          style={{ touchAction: "manipulation" }}
        >
          {expandedStage ? <Minimize2 className="h-4 w-4 text-[#0D9488]" /> : <Maximize2 className="h-4 w-4" />}
        </button>
      </div>

      {/* Subtle Telemetry Badge in Unobstructed Bottom-Left Canvas */}
      <div
        style={{ left: `${leftInsetPx > 0 ? leftInsetPx + 14 : 16}px` }}
        className={`pointer-events-none absolute bottom-[106px] z-10 hidden xl:flex items-center gap-2 rounded-full border px-3 py-1 text-[10px] font-mono backdrop-blur-xl transition-[left] duration-300 ${
          theme === "dark"
            ? "border-white/15 bg-[#0F1D33]/85 text-white/90"
            : "border-slate-900/10 bg-white/80 text-[#334155] shadow-sm"
        }`}
      >
        <span>NASA Blue &amp; Black Marble · {tierLabel}</span>
        <span>·</span>
        <span>FOV {DEFAULT_FOV}°</span>
        {config.solarMode === "utc" && <span>· UTC Terminator</span>}
      </div>
    </div>
  );
}
