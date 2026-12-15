"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { ArrowRight } from "lucide-react";

gsap.registerPlugin(ScrollTrigger, MotionPathPlugin);

const TRUCK_PILLARS = [
  {
    code: "01 — INVOICE VS PACKING LIST",
    detail: "Quantities, net/gross weights, carton counts, and HS classification checked deterministically.",
  },
  {
    code: "02 — BILL OF LADING CHECKS",
    detail: "Shipper, consignee, vessel, ports of loading/discharge, and on-board date consistency.",
  },
  {
    code: "03 — LC CLAUSE VERIFICATION",
    detail: "Documentary credit amounts, tolerances, expiry windows, and required document checklists.",
  },
  {
    code: "04 — INDIA EXIM COMPLIANCE",
    detail: "Shipping bill cross-checks against versioned DGFT, CBIC, ICEGATE, and RBI provenance.",
  },
];

const ROAD_MILESTONES = [
  {
    code: "01 — AMOUNT & CURRENCY RECONCILIATION",
    text: "Normalize currency formats (INR / ₹ / USD) and check line totals before bank submission.",
  },
  {
    code: "02 — PORTS, DATES & INCOTERMS",
    text: "Verify shipment dates and loading/discharge ports against Letter of Credit deadlines.",
  },
  {
    code: "03 — EVIDENCE-BACKED AUDIT TRAIL",
    text: "Trace every flagged mismatch back to exact page snippets without silent overwrites.",
  },
];

const SHIP_PILLARS = [
  {
    side: "left",
    title: "CROSS-DOCUMENT INTELLIGENCE",
    body: "Compare data across Commercial Invoices, Packing Lists, and Bills of Lading simultaneously.",
  },
  {
    side: "right",
    title: "EXPLAINABLE DISCREPANCIES",
    body: "Pinpoint exact conflicting values, source page references, and rule justification.",
  },
  {
    side: "left",
    title: "GUIDED CORRECTIONS",
    body: "Recommend clear corrective next steps for exporters, CHAs, and banks before filing.",
  },
  {
    side: "right",
    title: "AUDIT-READY REPORTS",
    body: "Download structured pre-submission PDF reviews with complete versioned provenance.",
  },
];

export function CinematicStory() {
  const desktopStageRef = useRef<HTMLDivElement>(null);

  // Scene 01 refs (Container Terminal)
  const scene1GroupRef = useRef<HTMLDivElement>(null);
  const openingTextRef = useRef<HTMLDivElement>(null);
  const terminalTextRef = useRef<HTMLDivElement>(null);
  const backdropWordRef = useRef<HTMLDivElement>(null);
  const stackerRef = useRef<HTMLDivElement>(null);
  const containersRef = useRef<HTMLDivElement>(null);

  // Scene 02 refs (Moving Freight Truck & #090909 Panel)
  const darkHorizonPanelRef = useRef<HTMLDivElement>(null);
  const truckSideRef = useRef<HTMLDivElement>(null);
  const truckWordRef = useRef<HTMLDivElement>(null);
  const truckCardsRef = useRef<HTMLDivElement>(null);
  const scene2HeaderRef = useRef<HTMLDivElement>(null);

  // Scene 03 refs (Progressive Animated Road + MotionPath Top-Down Truck)
  const scene3LayerRef = useRef<HTMLDivElement>(null);
  const roadBasePathRef = useRef<SVGPathElement>(null);
  const roadDashPathRef = useRef<SVGPathElement>(null);
  const truckTopRef = useRef<HTMLImageElement>(null);
  const scene3TextRef = useRef<HTMLDivElement>(null);
  const roadMilestoneRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Scene 04 refs (Coastal Iris Clip-Path -> Overhead Cargo Ship + Ocean + Clouds)
  const scene4LayerRef = useRef<HTMLDivElement>(null);
  const oceanImgRef = useRef<HTMLImageElement>(null);
  const shipTopRef = useRef<HTMLImageElement>(null);
  const cloudsImgRef = useRef<HTMLImageElement>(null);
  const shipHeadlineRef = useRef<HTMLDivElement>(null);
  const shipPillarRefs = useRef<Array<HTMLDivElement | null>>([]);
  const exitWhiteMaskRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mm = gsap.matchMedia();

    mm.add("(min-width: 768px) and (prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        const roadBase = roadBasePathRef.current;
        const roadDash = roadDashPathRef.current;
        const roadLen = roadBase ? roadBase.getTotalLength() : 2400;

        if (roadBase) {
          gsap.set(roadBase, {
            strokeDasharray: roadLen,
            strokeDashoffset: roadLen,
          });
        }
        if (roadDash) {
          gsap.set(roadDash, {
            strokeDasharray: "28 24",
            strokeDashoffset: 0,
            opacity: 0,
          });
        }

        // Initial states anchored deterministically cleanly off/on-stage
        gsap.set(terminalTextRef.current, { opacity: 0, y: 26 });
        gsap.set(darkHorizonPanelRef.current, { yPercent: 100 });
        gsap.set(truckSideRef.current, { x: "-42vw", opacity: 0 });
        gsap.set(truckWordRef.current, { opacity: 0, x: "8vw" });
        gsap.set(scene2HeaderRef.current, { opacity: 0, y: 20 });
        gsap.set(scene3LayerRef.current, { opacity: 0 });
        gsap.set(truckTopRef.current, { opacity: 0 });
        gsap.set(scene3TextRef.current, { opacity: 0, y: 24 });
        gsap.set(scene4LayerRef.current, { clipPath: "circle(0% at 51% 94%)" });
        gsap.set(cloudsImgRef.current, { opacity: 0, scale: 1.08 });
        gsap.set(shipHeadlineRef.current, { opacity: 0, y: 20 });
        gsap.set(exitWhiteMaskRef.current, { opacity: 0 });

        // ONE COORDINATED MASTER TIMELINE (0.00 -> 1.00 seamless continuous choreography)
        const master = gsap.timeline({
          scrollTrigger: {
            trigger: desktopStageRef.current,
            start: "top top",
            end: "+=480%",
            scrub: 1.0,
            pin: true,
            anticipatePin: 1,
          },
        });

        // ---------------------------------------------------------
        // SCENE 01 (0.00 -> 0.24): TERMINAL LIFT & PAN INTO HORIZON
        // ---------------------------------------------------------
        master
          .to(stackerRef.current, { x: "6vw", y: "2vh", duration: 0.14, ease: "power1.inOut" }, 0)
          .to(containersRef.current, { x: "-3vw", duration: 0.14, ease: "power1.inOut" }, 0)
          .to(backdropWordRef.current, { x: "-8vw", duration: 0.24, ease: "none" }, 0)
          .to(openingTextRef.current, { opacity: 0, y: -20, duration: 0.06, ease: "power2.in" }, 0.08)
          .to(terminalTextRef.current, { opacity: 1, y: 0, duration: 0.07, ease: "power2.out" }, 0.1)
          // Terminal exits cleanly leftward as Dark Horizon rises simultaneously
          .to(scene1GroupRef.current, { xPercent: -14, opacity: 0, duration: 0.09, ease: "power2.inOut" }, 0.19)

          // ---------------------------------------------------------
          // SCENE 02 (0.19 -> 0.48): MOVING FREIGHT TRUCK & WORKFLOW
          // ---------------------------------------------------------
          .to(darkHorizonPanelRef.current, { yPercent: 0, duration: 0.09, ease: "power2.out" }, 0.19)
          .to(truckWordRef.current, { opacity: 1, x: "-8vw", duration: 0.26, ease: "none" }, 0.21)
          .to(scene2HeaderRef.current, { opacity: 1, y: 0, duration: 0.06, ease: "power2.out" }, 0.23)
          .set(truckSideRef.current, { opacity: 1 }, 0.21)
          // Continuous full viewport crossing left -> right
          .to(truckSideRef.current, { x: "110vw", duration: 0.27, ease: "none" }, 0.21)
          .fromTo(
            truckCardsRef.current,
            { xPercent: 0 },
            { xPercent: -24, duration: 0.24, ease: "none" },
            0.23
          )
          // Dark horizon & truck typography clear down cleanly into Overhead Camera (0.43 -> 0.49)
          .to(truckWordRef.current, { opacity: 0, duration: 0.05 }, 0.43)
          .to(darkHorizonPanelRef.current, { yPercent: 100, duration: 0.08, ease: "power2.in" }, 0.43)

          // ---------------------------------------------------------
          // SCENE 03 (0.45 -> 0.76): ANIMATED SVG CURVE ROAD + MOTIONPATH TRUCK
          // ---------------------------------------------------------
          .to(scene3LayerRef.current, { opacity: 1, duration: 0.04, ease: "none" }, 0.45);

        if (roadBase) {
          master.to(roadBase, { strokeDashoffset: 0, duration: 0.14, ease: "power1.out" }, 0.45);
        }
        if (roadDash) {
          master
            .to(roadDash, { opacity: 1, duration: 0.04 }, 0.47)
            // Continuous forward dashed markings flowing along travel vector
            .to(roadDash, { strokeDashoffset: -720, duration: 0.29, ease: "none" }, 0.47);
        }

        master
          .to(truckTopRef.current, { opacity: 1, duration: 0.03 }, 0.48)
          .to(
            truckTopRef.current,
            {
              motionPath: {
                path: "#tcMasterRoadPath",
                align: "#tcMasterRoadPath",
                alignOrigin: [0.5, 0.5],
                autoRotate: true,
              },
              duration: 0.28,
              ease: "none",
            },
            0.48
          )
          .to(scene3TextRef.current, { opacity: 1, y: 0, duration: 0.06, ease: "power2.out" }, 0.49);

        roadMilestoneRefs.current.forEach((el, idx) => {
          if (!el) return;
          master.fromTo(
            el,
            { opacity: 0.12, y: 18 },
            { opacity: 1, y: 0, duration: 0.055, ease: "power2.out" },
            0.52 + idx * 0.06
          );
        });

        master
          .to(scene3TextRef.current, { opacity: 0, duration: 0.05 }, 0.71)
          .to(roadMilestoneRefs.current.filter(Boolean), { opacity: 0, duration: 0.05 }, 0.71)

          // ---------------------------------------------------------
          // SCENE 04 (0.71 -> 1.00): CIRCULAR QUAY CLIP-PATH -> OCEAN SHIP & CLOUDS
          // ---------------------------------------------------------
          .to(
            scene4LayerRef.current,
            { clipPath: "circle(155% at 51% 50%)", duration: 0.12, ease: "power2.inOut" },
            0.71
          )
          .fromTo(
            oceanImgRef.current,
            { yPercent: 8, scale: 1.18 },
            { yPercent: -12, scale: 1.08, duration: 0.29, ease: "none" },
            0.71
          )
          .fromTo(
            shipTopRef.current,
            { yPercent: 14, scale: 0.94 },
            { yPercent: -8, scale: 1.03, duration: 0.2, ease: "none" },
            0.72
          )
          .to(shipHeadlineRef.current, { opacity: 1, y: 0, duration: 0.05, ease: "power2.out" }, 0.75);

        shipPillarRefs.current.forEach((el, idx) => {
          if (!el) return;
          master.fromTo(
            el,
            { opacity: 0, y: 16 },
            { opacity: 1, y: 0, duration: 0.04, ease: "power2.out" },
            0.78 + idx * 0.025
          );
        });

        // Vessel sails off through drifting clouds into crisp white TradeCheck Product Reveal
        master
          .to(shipTopRef.current, { scale: 0.22, yPercent: -18, opacity: 0.35, duration: 0.08, ease: "power2.in" }, 0.91)
          .to(shipHeadlineRef.current, { opacity: 0, duration: 0.05 }, 0.91)
          .to(shipPillarRefs.current.filter(Boolean), { opacity: 0, duration: 0.05 }, 0.91)
          .to(cloudsImgRef.current, { opacity: 0.95, scale: 1, duration: 0.07, ease: "power1.inOut" }, 0.92)
          .to(exitWhiteMaskRef.current, { opacity: 1, duration: 0.04, ease: "power1.in" }, 0.96);
      }, desktopStageRef);

      return () => ctx.revert();
    });

    return () => mm.revert();
  }, []);

  return (
    <section aria-label="TradeCheck AI Continuous Scroll Story" className="relative bg-[#FFFFFF] text-[#090909]">
      {/* ================= DESKTOP & TABLET (>=768px): ONE COORDINATED PINNED STAGE ================= */}
      <div ref={desktopStageRef} className="hidden md:block relative h-[100dvh] w-full overflow-hidden bg-[#FFFFFF]">
        {/* SCENE 01: CONTAINER TERMINAL */}
        <div ref={scene1GroupRef} className="absolute inset-0 z-10 flex flex-col justify-between pt-20">
          <div
            ref={backdropWordRef}
            aria-hidden="true"
            className="absolute inset-x-0 bottom-[22dvh] pointer-events-none select-none text-center overflow-hidden"
          >
            <span className="font-display font-bold uppercase tracking-[-0.04em] text-[#090909]/[0.055] text-[15vw] leading-none whitespace-nowrap">
              TRADECHECK
            </span>
          </div>

          <div className="relative z-20 max-w-[1360px] mx-auto w-full px-10 lg:px-14 pt-4">
            <div className="relative min-h-[220px]">
              {/* Opening Copy */}
              <div ref={openingTextRef} className="space-y-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#475569]">
                  TRADECHECK AI · PRE-SUBMISSION INTELLIGENCE
                </p>
                <h1 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.94] text-[clamp(2.4rem,5.2vw,4.8rem)] text-[#090909] max-w-4xl">
                  GLOBAL TRADE.
                  <br />
                  <span className="text-[#123B58]">ZERO ROOM FOR ERROR.</span>
                </h1>
                <div className="pt-1 flex items-center gap-5">
                  <Link
                    href="/app"
                    className="group inline-flex items-center gap-2.5 bg-[#090909] hover:bg-[#123B58] text-white px-6 py-3 text-xs font-semibold uppercase tracking-wider transition-colors"
                  >
                    <span>Explore Workspace</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                  <a
                    href="#product"
                    className="text-xs font-mono uppercase tracking-wider text-[#475569] hover:text-[#090909] border-b border-[#E2E5E8] pb-0.5 transition-colors"
                  >
                    Jump to Live Workspace →
                  </a>
                </div>
              </div>

              {/* Container Decision Copy */}
              <div ref={terminalTextRef} className="absolute inset-0 space-y-3 pointer-events-none">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#3B82F6]">
                  CROSS-DOCUMENT VERIFICATION
                </p>
                <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.94] text-[clamp(2.2rem,4.8vw,4.3rem)] text-[#090909] max-w-3xl">
                  EVERY DOCUMENT
                  <br />
                  <span className="text-[#123B58]">CARRIES A DECISION.</span>
                </h2>
                <p className="text-sm lg:text-base text-[#475569] max-w-xl leading-relaxed">
                  Before containers clear the gate, Commercial Invoices, Packing Lists, and Letters of Credit must agree on every figure and clause.
                </p>
              </div>
            </div>
          </div>

          {/* Terminal Floor Machinery */}
          <div className="relative z-10 w-full mt-auto h-[45dvh] flex items-end justify-between px-10 lg:px-14 pb-[5dvh]">
            <div aria-hidden="true" className="absolute inset-x-0 bottom-[5dvh] h-[2px] bg-[#090909]" />
            <div ref={stackerRef} className="w-[33vw] max-w-[500px] will-change-transform origin-bottom">
              <img
                src="/assets/reach-stacker.png"
                alt="Freight reach stacker lifting container"
                className="w-full h-auto object-contain select-none"
              />
            </div>
            <div ref={containersRef} className="w-[23vw] max-w-[350px] will-change-transform origin-bottom">
              <img
                src="/assets/containers-stack.png"
                alt="Stacked shipping containers"
                className="w-full h-auto object-contain select-none"
              />
            </div>
          </div>
        </div>

        {/* SCENE 02: MOVING FREIGHT TRUCK ON RISING #090909 HORIZON */}
        <div
          ref={truckWordRef}
          aria-hidden="true"
          className="absolute inset-x-0 bottom-[58dvh] z-10 pointer-events-none select-none text-center overflow-hidden"
        >
          <span className="font-display font-bold uppercase tracking-[-0.04em] text-[#090909]/[0.075] text-[13vw] leading-none whitespace-nowrap">
            ZERO DELAY
          </span>
        </div>

        <div
          ref={truckSideRef}
          className="absolute bottom-[56dvh] left-0 z-20 w-[32vw] max-w-[490px] translate-y-[2px] pointer-events-none will-change-transform"
        >
          <img
            src="/assets/truck-side.png"
            alt="Freight container truck crossing terminal horizon"
            className="w-full h-auto object-contain select-none"
          />
        </div>

        <div
          ref={darkHorizonPanelRef}
          className="absolute inset-x-0 bottom-0 h-[56dvh] z-20 bg-[#090909] text-white px-10 lg:px-14 py-9 flex flex-col justify-between overflow-hidden will-change-transform"
        >
          <div ref={scene2HeaderRef} className="max-w-[1360px] mx-auto w-full grid grid-cols-12 gap-6 items-end">
            <div className="col-span-7">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#3B82F6] mb-2">
                DOCUMENTATION RISK
              </p>
              <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(1.85rem,3.8vw,3.3rem)] text-white">
                ONE MISMATCH
                <br />
                <span className="text-[#AAB5BE]">CAN DELAY EVERYTHING.</span>
              </h2>
            </div>
            <div className="col-span-5">
              <p className="text-sm text-[#AAB5BE] leading-relaxed max-w-md">
                A single inconsistent weight, HS code, or shipment date can hold a container at port or trigger bank amendments.
              </p>
            </div>
          </div>

          <div className="max-w-[1360px] mx-auto w-full">
            <div ref={truckCardsRef} className="flex w-[128%] gap-10 will-change-transform">
              {TRUCK_PILLARS.map((pillar) => (
                <div key={pillar.code} className="w-1/4 border-t border-white/20 pt-4 space-y-2 shrink-0">
                  <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-white">
                    {pillar.code}
                  </p>
                  <p className="text-sm text-[#AAB5BE] leading-relaxed">{pillar.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* SCENE 03: PROGRESSIVE ANIMATED SVG CURVE ROAD + TOP-DOWN MOTIONPATH TRUCK */}
        <div ref={scene3LayerRef} className="absolute inset-0 z-[25] bg-[#FFFFFF] pointer-events-none">
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full"
          >
            {/* Unrolling Asphalt Road Track */}
            <path
              ref={roadBasePathRef}
              id="tcMasterRoadPath"
              d="M -160 250 L 380 250 C 660 250 740 340 740 580 L 740 1040"
              fill="none"
              stroke="#111111"
              strokeWidth="168"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Advancing Dashed Centerline along direction of travel */}
            <path
              ref={roadDashPathRef}
              d="M -160 250 L 380 250 C 660 250 740 340 740 580 L 740 1040"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="5"
              strokeLinecap="butt"
            />
          </svg>

          {/* Realistic Top-Down Freight Truck riding MotionPath */}
          <img
            ref={truckTopRef}
            src="/assets/truck-top.png"
            alt="Top-down container truck following verification route"
            className="absolute z-10 w-[11.5vw] max-w-[168px] h-auto object-contain select-none will-change-transform"
          />

          <div className="relative z-20 max-w-[1360px] mx-auto h-full px-10 lg:px-14 pt-24 pb-12 grid grid-cols-12 items-end">
            <div ref={scene3TextRef} className="col-span-5 space-y-3">
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#3B82F6]">
                PRE-SUBMISSION CHECKS
              </p>
              <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(1.85rem,3.6vw,3.2rem)] text-[#090909]">
                CHECK EVERY DETAIL.
                <br />
                <span className="text-[#475569]">BEFORE EVERY SUBMISSION.</span>
              </h2>
            </div>

            <div className="col-span-4 col-start-9 my-auto space-y-6">
              {ROAD_MILESTONES.map((item, idx) => (
                <div
                  key={item.code}
                  ref={(el) => {
                    roadMilestoneRefs.current[idx] = el;
                  }}
                  className="border-t border-[#E2E5E8] pt-4 space-y-1.5 bg-white/85 backdrop-blur-sm pr-2"
                >
                  <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-[#090909]">
                    {item.code}
                  </p>
                  <p className="text-sm text-[#475569] leading-relaxed">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* SCENE 04: QUAY CLIP-PATH EXPANSION -> OVERHEAD CARGO SHIP + CLOUDS */}
        <div
          ref={scene4LayerRef}
          className="absolute inset-0 z-30 bg-[#071B2C] text-white overflow-hidden pointer-events-none will-change-transform"
        >
          <img
            ref={oceanImgRef}
            src="/assets/ocean.jpg"
            alt="Deep blue ocean water aerial backdrop"
            className="absolute inset-0 w-full h-full object-cover select-none will-change-transform"
          />
          <div aria-hidden="true" className="absolute inset-0 bg-[#071B2C]/35" />

          <div className="absolute inset-0 flex items-center justify-center z-10">
            <img
              ref={shipTopRef}
              src="/assets/ship-top.png"
              alt="Overhead container vessel moving across ocean"
              style={{
                WebkitMaskImage: "radial-gradient(ellipse 68% 82% at center, black 50%, transparent 94%)",
                maskImage: "radial-gradient(ellipse 68% 82% at center, black 50%, transparent 94%)",
              }}
              className="w-[15vw] max-w-[235px] h-auto object-contain select-none will-change-transform"
            />
          </div>

          <img
            ref={cloudsImgRef}
            src="/assets/clouds.jpg"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover select-none z-30 will-change-transform"
          />

          <div className="relative z-20 max-w-[1360px] mx-auto w-full h-full px-10 lg:px-14 pt-24 pb-12 flex flex-col justify-between">
            <div ref={shipHeadlineRef} className="text-center max-w-4xl mx-auto">
              <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#AAB5BE] mb-2">
                GLOBAL MARITIME READINESS
              </p>
              <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(1.85rem,4vw,3.5rem)] text-white drop-shadow-[0_2px_16px_rgba(7,27,44,0.85)]">
                TRADE MOVES FORWARD.
                <br />
                <span className="text-[#3B82F6]">WITH TRADECHECK AI.</span>
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-x-64 lg:gap-x-80 gap-y-8 my-auto">
              {SHIP_PILLARS.map((item, idx) => (
                <div
                  key={item.title}
                  ref={(el) => {
                    shipPillarRefs.current[idx] = el;
                  }}
                  className={`border-t border-white/25 pt-4 ${item.side === "right" ? "text-right" : ""}`}
                >
                  <h3 className="font-display text-sm font-bold uppercase tracking-wider text-white drop-shadow">
                    {item.title}
                  </h3>
                  <p className="text-sm text-white/85 mt-1.5 leading-relaxed drop-shadow">{item.body}</p>
                </div>
              ))}
            </div>
            <div aria-hidden="true" className="h-4" />
          </div>

          {/* Smooth bright fade into Section 05 Product Showcase */}
          <div ref={exitWhiteMaskRef} aria-hidden="true" className="absolute inset-0 bg-[#FFFFFF] z-40" />
        </div>
      </div>

      {/* ================= MOBILE (<768px): UNPINNED SEQUENTIAL EDITORIAL FLOW ================= */}
      <div className="md:hidden divide-y divide-[#E2E5E8]">
        {/* Mobile Opening & Container */}
        <div className="bg-[#FFFFFF] pt-20 pb-8 px-5 space-y-6">
          <div className="space-y-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#475569]">
              TRADECHECK AI · PRE-SUBMISSION INTELLIGENCE
            </p>
            <h1 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-3xl text-[#090909]">
              GLOBAL TRADE. <span className="text-[#123B58]">ZERO ROOM FOR ERROR.</span>
            </h1>
            <p className="text-sm text-[#475569]">
              Every document carries a decision before containers reach the gate.
            </p>
            <Link
              href="/app"
              className="inline-flex items-center gap-2 bg-[#090909] text-white px-5 py-3 text-xs font-semibold uppercase tracking-wider"
            >
              <span>Explore Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="flex items-end justify-between border-b-2 border-[#090909] pt-2">
            <img src="/assets/reach-stacker.png" alt="Reach stacker" className="w-[56%] h-auto object-contain" />
            <img src="/assets/containers-stack.png" alt="Containers" className="w-[38%] h-auto object-contain" />
          </div>
        </div>

        {/* Mobile Truck */}
        <div className="bg-[#090909] text-white px-5 py-12 space-y-6">
          <img src="/assets/truck-side.png" alt="Freight truck" className="w-[78%] h-auto object-contain mx-auto" />
          <div className="space-y-2">
            <h2 className="font-display font-bold uppercase leading-[0.96] text-2xl">
              ONE MISMATCH <span className="text-[#AAB5BE]">CAN DELAY EVERYTHING.</span>
            </h2>
          </div>
          <div className="space-y-4">
            {TRUCK_PILLARS.map((p) => (
              <div key={p.code} className="border-t border-white/15 pt-3">
                <p className="font-mono text-[11px] font-semibold uppercase text-white">{p.code}</p>
                <p className="text-xs text-[#AAB5BE] mt-1">{p.detail}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Mobile Road */}
        <div className="bg-[#FFFFFF] px-5 py-12 space-y-6">
          <h2 className="font-display font-bold uppercase leading-[0.96] text-2xl text-[#090909]">
            CHECK EVERY DETAIL. BEFORE EVERY SUBMISSION.
          </h2>
          <div className="relative h-52 w-full overflow-hidden border border-[#E2E5E8]">
            <img src="/assets/road-turn.png" alt="Curved road route" className="w-full h-full object-cover" />
            <img
              src="/assets/truck-top.png"
              alt="Overhead truck"
              className="w-28 h-auto object-contain absolute left-[18%] top-[18%]"
            />
          </div>
          <div className="space-y-4">
            {ROAD_MILESTONES.map((m) => (
              <div key={m.code} className="border-t border-[#E2E5E8] pt-3">
                <p className="font-mono text-[11px] font-semibold uppercase text-[#090909]">{m.code}</p>
                <p className="text-xs text-[#475569] mt-1">{m.text}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Mobile Ship */}
        <div className="relative bg-[#071B2C] text-white px-5 py-14 space-y-6 overflow-hidden">
          <img src="/assets/ocean.jpg" alt="" className="absolute inset-0 w-full h-full object-cover opacity-75" />
          <div className="relative z-10 space-y-6">
            <h2 className="font-display font-bold uppercase leading-[0.96] text-2xl text-center">
              TRADE MOVES FORWARD. <span className="text-[#3B82F6]">WITH TRADECHECK AI.</span>
            </h2>
            <div className="space-y-3">
              {SHIP_PILLARS.map((item) => (
                <div key={item.title} className="bg-[#071B2C]/75 border-t border-white/25 p-3">
                  <p className="font-display text-xs font-bold uppercase">{item.title}</p>
                  <p className="text-xs text-white/85 mt-1">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
