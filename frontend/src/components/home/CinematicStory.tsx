"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { ArrowRight, CheckCircle2, FileCheck2, Landmark, Scale, Ship } from "lucide-react";

gsap.registerPlugin(ScrollTrigger, MotionPathPlugin);

const TRUCK_PILLARS = [
  {
    code: "01 — INVOICE VS PACKING LIST",
    detail: "Quantities, net/gross weights, carton counts, and HS classification checked deterministically.",
    icon: FileCheck2,
  },
  {
    code: "02 — BILL OF LADING CHECKS",
    detail: "Shipper, consignee, vessel, ports of loading/discharge, and on-board date consistency.",
    icon: Ship,
  },
  {
    code: "03 — LC CLAUSE VERIFICATION",
    detail: "Documentary credit amounts, tolerances, expiry windows, and required document checklists.",
    icon: Landmark,
  },
  {
    code: "04 — INDIA EXIM COMPLIANCE",
    detail: "Shipping bill cross-checks against versioned DGFT, CBIC, ICEGATE, and RBI provenance.",
    icon: Scale,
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
    pos: "top-left",
    title: "CROSS-DOCUMENT INTELLIGENCE",
    body: "Compare data across Commercial Invoices, Packing Lists, and Bills of Lading simultaneously.",
  },
  {
    pos: "top-right",
    title: "EXPLAINABLE DISCREPANCIES",
    body: "Pinpoint exact conflicting values, source page references, and rule justification.",
  },
  {
    pos: "mid-left",
    title: "GUIDED CORRECTIONS",
    body: "Recommend clear corrective next steps for exporters, CHAs, and banks before filing.",
  },
  {
    pos: "mid-right",
    title: "AUDIT-READY REPORTS",
    body: "Download structured pre-submission PDF reviews with complete versioned provenance.",
  },
  {
    pos: "bottom-center",
    title: "INDIA EXIM READY",
    body: "Built around DGFT IEC, CBIC 8-digit ITC-HS codes, ICEGATE Shipping Bills, and RBI EDPMS alignment.",
  },
];

export function CinematicStory() {
  const sectionRef = useRef<HTMLElement>(null);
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
  const scene2HeaderRef = useRef<HTMLDivElement>(null);
  const truckCardsWrapRef = useRef<HTMLDivElement>(null);
  const truckCardsRef = useRef<HTMLDivElement>(null);

  // Scene 03 refs (Progressive Animated Road + MotionPath Top-Down Truck)
  const scene3LayerRef = useRef<HTMLDivElement>(null);
  const roadBasePathRef = useRef<SVGPathElement>(null);
  const roadDashPathRef = useRef<SVGPathElement>(null);
  const truckTopRef = useRef<HTMLImageElement>(null);
  const scene3TextRef = useRef<HTMLDivElement>(null);
  const scene3SubRef = useRef<HTMLDivElement>(null);
  const roadMilestoneRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Scene 04 refs (Water-line Wipe -> Overhead Cargo Ship + 5 Pillars)
  const scene4LayerRef = useRef<HTMLDivElement>(null);
  const oceanImgRef = useRef<HTMLImageElement>(null);
  const shipTopRef = useRef<HTMLImageElement>(null);
  const shipHeadlineRef = useRef<HTMLDivElement>(null);
  const shipPillarRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Scene 05 refs (Drifting Clouds -> Realistic Cargo Plane -> White Studio Exit)
  const cloudsImgRef = useRef<HTMLImageElement>(null);
  const planeLayerRef = useRef<HTMLDivElement>(null);
  const planeImgRef = useRef<HTMLImageElement>(null);
  const planeCaptionRef = useRef<HTMLDivElement>(null);
  const exitWhiteMaskRef = useRef<HTMLDivElement>(null);

  // Mobile scroll refs
  const mobileWrapRef = useRef<HTMLDivElement>(null);
  const mTruckRef = useRef<HTMLImageElement>(null);
  const mRoadTruckRef = useRef<HTMLImageElement>(null);
  const mShipRef = useRef<HTMLImageElement>(null);
  const mPlaneRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const mm = gsap.matchMedia();

    // DESKTOP & TABLET: ONE CONTINUOUS MASTER TIMELINE (0.00 -> 1.00)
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

        // Initial stage states
        gsap.set(terminalTextRef.current, { opacity: 0, y: 24 });
        gsap.set(darkHorizonPanelRef.current, { yPercent: 100 });
        gsap.set(truckSideRef.current, { x: "-44vw", opacity: 0 });
        gsap.set(truckWordRef.current, { opacity: 0, x: "6vw" });
        gsap.set(scene2HeaderRef.current, { opacity: 0, y: 18 });
        gsap.set(truckCardsWrapRef.current, { opacity: 0, y: 24 });
        gsap.set(truckCardsRef.current, { xPercent: 10 });
        gsap.set(scene3LayerRef.current, { opacity: 0 });
        gsap.set(truckTopRef.current, { opacity: 0 });
        gsap.set(scene3TextRef.current, { opacity: 0, y: 20 });
        gsap.set(scene3SubRef.current, { opacity: 0, y: 16 });
        gsap.set(scene4LayerRef.current, { clipPath: "inset(100% 0% 0% 0%)" });
        gsap.set(oceanImgRef.current, { yPercent: 10, scale: 1.18 });
        gsap.set(shipTopRef.current, { yPercent: 22, scale: 1.08 });
        gsap.set(shipHeadlineRef.current, { opacity: 0, y: 18 });
        gsap.set(cloudsImgRef.current, { opacity: 0, scale: 1.1 });
        gsap.set(planeLayerRef.current, { opacity: 0 });
        gsap.set(planeImgRef.current, { x: "-52vw", y: "12vh", scale: 1.25, rotation: 174 });
        gsap.set(planeCaptionRef.current, { opacity: 0, y: 18 });
        gsap.set(exitWhiteMaskRef.current, { opacity: 0 });

        const master = gsap.timeline({
          scrollTrigger: {
            trigger: desktopStageRef.current,
            start: "top top",
            end: "+=620%",
            scrub: 1.0,
            pin: true,
            anticipatePin: 1,
          },
        });

        // ACT 01 (0.00 -> 0.17): TERMINAL LIFT -> DECISION COPY -> HORIZON RISE
        master
          .to(stackerRef.current, { x: "5vw", y: "1.5vh", duration: 0.12, ease: "power1.inOut" }, 0)
          .to(containersRef.current, { x: "-3vw", duration: 0.12, ease: "power1.inOut" }, 0)
          .to(backdropWordRef.current, { x: "-6vw", duration: 0.18, ease: "none" }, 0)
          .to(openingTextRef.current, { opacity: 0, y: -18, duration: 0.05, ease: "power2.in" }, 0.06)
          .to(terminalTextRef.current, { opacity: 1, y: 0, duration: 0.06, ease: "power2.out" }, 0.075)
          .to(scene1GroupRef.current, { xPercent: -12, opacity: 0, duration: 0.07, ease: "power2.inOut" }, 0.145)

          // ACT 02 (0.145 -> 0.42): MOVING FREIGHT TRUCK ALONG #090909 HORIZON
          .to(darkHorizonPanelRef.current, { yPercent: 0, duration: 0.075, ease: "power2.out" }, 0.145)
          .to(truckWordRef.current, { opacity: 1, x: "-7vw", duration: 0.24, ease: "none" }, 0.165)
          .set(truckSideRef.current, { opacity: 1 }, 0.165)
          .to(truckSideRef.current, { x: "112vw", duration: 0.255, ease: "none" }, 0.165)
          // First dark sub-phase: split editorial header
          .to(scene2HeaderRef.current, { opacity: 1, y: 0, duration: 0.05, ease: "power2.out" }, 0.185)
          .to(scene2HeaderRef.current, { opacity: 0, y: -16, duration: 0.045, ease: "power2.in" }, 0.255)
          // Second dark sub-phase: 4 verification pillars glide cleanly into full-width frame
          .to(truckCardsWrapRef.current, { opacity: 1, y: 0, duration: 0.045, ease: "power2.out" }, 0.275)
          .to(truckCardsRef.current, { xPercent: 0, duration: 0.095, ease: "power2.out" }, 0.275)
          // Exit Act 02 cleanly into Top-Down Road
          .to(truckWordRef.current, { opacity: 0, duration: 0.04 }, 0.39)
          .to(darkHorizonPanelRef.current, { yPercent: 100, duration: 0.065, ease: "power2.in" }, 0.39)

          // ACT 03 (0.405 -> 0.65): PROGRESSIVE CURVED ROAD + MOTIONPATH TOP-DOWN TRUCK
          .to(scene3LayerRef.current, { opacity: 1, duration: 0.035, ease: "none" }, 0.405);

        if (roadBase) {
          master.to(roadBase, { strokeDashoffset: 0, duration: 0.11, ease: "power1.out" }, 0.405);
        }
        if (roadDash) {
          master
            .to(roadDash, { opacity: 1, duration: 0.03 }, 0.425)
            .to(roadDash, { strokeDashoffset: -760, duration: 0.225, ease: "none" }, 0.425);
        }

        master
          .to(truckTopRef.current, { opacity: 1, duration: 0.025 }, 0.43)
          .to(
            truckTopRef.current,
            {
              motionPath: {
                path: "#tcMasterRoadPath",
                align: "#tcMasterRoadPath",
                alignOrigin: [0.5, 0.5],
                autoRotate: true,
              },
              duration: 0.22,
              ease: "none",
            },
            0.43
          )
          .to(scene3TextRef.current, { opacity: 1, y: 0, duration: 0.045, ease: "power2.out" }, 0.445)
          .to(scene3SubRef.current, { opacity: 1, y: 0, duration: 0.045, ease: "power2.out" }, 0.465);

        roadMilestoneRefs.current.forEach((el, idx) => {
          if (!el) return;
          master.fromTo(
            el,
            { opacity: 0.1, y: 18 },
            { opacity: 1, y: 0, duration: 0.045, ease: "power2.out" },
            0.47 + idx * 0.045
          );
        });

        master
          .to([scene3TextRef.current, scene3SubRef.current], { opacity: 0, duration: 0.04 }, 0.61)
          .to(roadMilestoneRefs.current.filter(Boolean), { opacity: 0, duration: 0.04 }, 0.61)

          // ACT 04 (0.615 -> 0.84): WATER-LINE QUAY WIPE -> CARGO SHIP & 5 PILLARS
          .to(
            scene4LayerRef.current,
            { clipPath: "inset(0% 0% 0% 0%)", duration: 0.095, ease: "power2.inOut" },
            0.615
          )
          .to(oceanImgRef.current, { yPercent: -12, scale: 1.04, duration: 0.23, ease: "none" }, 0.615)
          .to(shipTopRef.current, { yPercent: -4, scale: 0.66, duration: 0.18, ease: "none" }, 0.62)
          .to(shipHeadlineRef.current, { opacity: 1, y: 0, duration: 0.045, ease: "power2.out" }, 0.675);

        shipPillarRefs.current.forEach((el, idx) => {
          if (!el) return;
          master.fromTo(
            el,
            { opacity: 0, y: 14 },
            { opacity: 1, y: 0, duration: 0.032, ease: "power2.out" },
            0.705 + idx * 0.02
          );
        });

        // ACT 05 (0.82 -> 1.00): CLOUDS DRIFT IN -> REALISTIC CARGO AIRCRAFT CROSSES SKY -> WHITE STUDIO
        master
          .to(shipHeadlineRef.current, { opacity: 0, duration: 0.04 }, 0.82)
          .to(shipPillarRefs.current.filter(Boolean), { opacity: 0, duration: 0.04 }, 0.82)
          .to(shipTopRef.current, { scale: 0.14, yPercent: -18, opacity: 0.15, duration: 0.08, ease: "power2.in" }, 0.82)
          .to(cloudsImgRef.current, { opacity: 0.96, scale: 1, duration: 0.075, ease: "power1.inOut" }, 0.825)
          .to(planeLayerRef.current, { opacity: 1, duration: 0.035, ease: "power1.out" }, 0.855)
          .to(
            planeImgRef.current,
            { x: "96vw", y: "-14vh", scale: 0.64, rotation: 170, duration: 0.135, ease: "none" },
            0.855
          )
          .to(planeCaptionRef.current, { opacity: 1, y: 0, duration: 0.04, ease: "power2.out" }, 0.885)
          .to(planeCaptionRef.current, { opacity: 0, y: -14, duration: 0.035, ease: "power2.in" }, 0.945)
          .to(exitWhiteMaskRef.current, { opacity: 1, duration: 0.055, ease: "power1.inOut" }, 0.945);
      }, desktopStageRef);

      return () => ctx.revert();
    });

    // MOBILE (<768px): PRESERVES ALL 5 ACTS INCLUDING ROAD, SHIP & AIRCRAFT WITH CLEAN SCROLL MOTION
    mm.add("(max-width: 767px) and (prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        if (mTruckRef.current) {
          gsap.fromTo(
            mTruckRef.current,
            { xPercent: -18 },
            {
              xPercent: 18,
              ease: "none",
              scrollTrigger: { trigger: mTruckRef.current, start: "top 88%", end: "bottom 20%", scrub: true },
            }
          );
        }
        if (mRoadTruckRef.current) {
          gsap.fromTo(
            mRoadTruckRef.current,
            { xPercent: -16, yPercent: -10, rotation: 0 },
            {
              xPercent: 34,
              yPercent: 48,
              rotation: 78,
              ease: "none",
              scrollTrigger: { trigger: mRoadTruckRef.current, start: "top 85%", end: "bottom 20%", scrub: true },
            }
          );
        }
        if (mShipRef.current) {
          gsap.fromTo(
            mShipRef.current,
            { yPercent: 16, scale: 1.05 },
            {
              yPercent: -12,
              scale: 0.84,
              ease: "none",
              scrollTrigger: { trigger: mShipRef.current, start: "top 90%", end: "bottom 15%", scrub: true },
            }
          );
        }
        if (mPlaneRef.current) {
          gsap.fromTo(
            mPlaneRef.current,
            { xPercent: -40, yPercent: 12, scale: 1.05, rotation: 174 },
            {
              xPercent: 55,
              yPercent: -18,
              scale: 0.72,
              rotation: 170,
              ease: "none",
              scrollTrigger: { trigger: mPlaneRef.current, start: "top 92%", end: "bottom 15%", scrub: true },
            }
          );
        }
      }, mobileWrapRef);

      return () => ctx.revert();
    });

    return () => mm.revert();
  }, []);

  return (
    <section
      id="trade-film"
      ref={sectionRef}
      aria-label="TradeCheck AI Continuous Scroll Story"
      className="relative bg-[#FFFFFF] text-[#090909]"
    >
      {/* ================= DESKTOP & TABLET (>=768px): ONE COORDINATED PINNED STAGE ================= */}
      <div ref={desktopStageRef} className="hidden md:block relative h-[100dvh] w-full overflow-hidden bg-[#FFFFFF]">
        {/* ACT 01: CONTAINER TERMINAL */}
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
          <div className="relative z-10 w-full mt-auto h-[45dvh] flex items-end justify-between px-10 lg:px-14 pb-[5.5dvh]">
            <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[5.5dvh] bg-[#090909]" />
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

        {/* ACT 02: MOVING FREIGHT TRUCK ON RISING #090909 HORIZON */}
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
          className="absolute inset-x-0 bottom-0 h-[56dvh] z-20 bg-[#090909] text-white px-10 lg:px-14 py-9 overflow-hidden will-change-transform"
        >
          <div className="relative max-w-[1360px] mx-auto w-full h-full flex flex-col justify-center">
            {/* Editorial Intro (First Dark Sub-Phase) */}
            <div ref={scene2HeaderRef} className="grid grid-cols-12 gap-6 items-center">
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
              <div className="col-span-5 space-y-5">
                <p className="text-sm text-[#AAB5BE] leading-relaxed max-w-md">
                  A single inconsistent weight, HS code, or shipment date can hold a container at port or trigger costly bank amendments.
                </p>
                <a
                  href="#product"
                  className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-white/30 px-5 py-2 text-[11px] font-mono uppercase tracking-[0.18em] text-white hover:bg-white hover:text-[#090909] transition-colors"
                >
                  EXPLORE CHECKS
                </a>
              </div>
            </div>

            {/* 4 Verification Pillars (Second Dark Sub-Phase, full-width zero edge clipping) */}
            <div ref={truckCardsWrapRef} className="absolute inset-0 flex items-center pointer-events-none">
              <div ref={truckCardsRef} className="grid grid-cols-4 gap-8 w-full will-change-transform">
                {TRUCK_PILLARS.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <div key={pillar.code} className="border-t border-white/20 pt-5 space-y-2.5">
                      <Icon className="w-5 h-5 text-[#3B82F6]" />
                      <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-white">
                        {pillar.code}
                      </p>
                      <p className="text-sm text-[#AAB5BE] leading-relaxed">{pillar.detail}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* ACT 03: PROGRESSIVE ANIMATED SVG CURVE ROAD + TOP-DOWN MOTIONPATH TRUCK */}
        <div ref={scene3LayerRef} className="absolute inset-0 z-[25] bg-[#FFFFFF] pointer-events-none">
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full"
          >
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
            <path
              ref={roadDashPathRef}
              d="M -160 250 L 380 250 C 660 250 740 340 740 580 L 740 1040"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="5"
              strokeLinecap="butt"
            />
          </svg>

          <img
            ref={truckTopRef}
            src="/assets/truck-top.png"
            alt="Top-down container truck following verification route"
            className="absolute z-10 w-[11.5vw] max-w-[168px] h-auto object-contain select-none will-change-transform"
          />

          <div className="relative z-20 max-w-[1360px] mx-auto h-full px-10 lg:px-14 pt-20 pb-12 grid grid-cols-12">
            {/* Anchored strictly in lower-left white quadrant below the incoming horizontal road */}
            <div className="col-span-5 flex flex-col justify-end h-full pb-10 space-y-6">
              <div ref={scene3TextRef} className="space-y-3">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#3B82F6]">
                  PRE-SUBMISSION CHECKS
                </p>
                <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(1.85rem,3.4vw,3rem)] text-[#090909]">
                  CHECK EVERY DETAIL.
                  <br />
                  <span className="text-[#475569]">BEFORE EVERY SUBMISSION.</span>
                </h2>
              </div>

              <p ref={scene3SubRef} className="text-sm text-[#475569] leading-relaxed max-w-sm">
                Every shipment pairs commercial terms with transport routing. TradeCheck verifies dates, quantities, ports, and regulatory codes along every handoff.
              </p>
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

        {/* ACT 04 & ACT 05: WATER-LINE QUAY WIPE -> CARGO SHIP + 5 PILLARS -> CLOUDS + CARGO AIRCRAFT -> WHITE EXIT */}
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

          <div className="relative z-20 max-w-[1360px] mx-auto w-full h-full px-10 lg:px-14 pt-20 pb-10 flex flex-col justify-between">
            <div ref={shipHeadlineRef} className="text-center max-w-4xl mx-auto">
              <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#AAB5BE] mb-2">
                GLOBAL MARITIME READINESS
              </p>
              <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(1.75rem,3.8vw,3.3rem)] text-white drop-shadow-[0_2px_16px_rgba(7,27,44,0.85)]">
                TRADE MOVES FORWARD.
                <br />
                <span className="text-[#3B82F6]">WITH TRADECHECK AI.</span>
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-x-64 lg:gap-x-80 gap-y-6 my-auto">
              {SHIP_PILLARS.slice(0, 4).map((item, idx) => (
                <div
                  key={item.title}
                  ref={(el) => {
                    shipPillarRefs.current[idx] = el;
                  }}
                  className={`border-t border-white/25 pt-3.5 ${idx % 2 === 1 ? "text-right" : ""}`}
                >
                  <h3 className="font-display text-sm font-bold uppercase tracking-wider text-white drop-shadow">
                    {item.title}
                  </h3>
                  <p className="text-sm text-white/85 mt-1 leading-relaxed drop-shadow">{item.body}</p>
                </div>
              ))}
            </div>

            <div
              ref={(el) => {
                shipPillarRefs.current[4] = el;
              }}
              className="max-w-md mx-auto text-center border-t border-white/25 pt-3"
            >
              <h3 className="font-display text-sm font-bold uppercase tracking-wider text-white drop-shadow">
                {SHIP_PILLARS[4].title}
              </h3>
              <p className="text-xs text-white/85 mt-1 leading-relaxed drop-shadow">{SHIP_PILLARS[4].body}</p>
            </div>
          </div>

          {/* ACT 05: DRIFTING CLOUDS + MANDATORY REALISTIC CARGO AIRCRAFT TRANSITION */}
          <img
            ref={cloudsImgRef}
            src="/assets/clouds.jpg"
            alt="Soft aerial cloud layer above ocean shipping lanes"
            className="absolute inset-0 w-full h-full object-cover select-none z-30 will-change-transform"
          />

          <div ref={planeLayerRef} className="absolute inset-0 z-30 overflow-hidden pointer-events-none">
            <img
              ref={planeImgRef}
              src="/assets/plane-top.png"
              alt="Overhead international cargo aircraft soaring above cloud deck"
              className="absolute top-1/2 -translate-y-1/2 left-0 w-[44vw] max-w-[660px] h-auto object-contain select-none drop-shadow-[0_24px_36px_rgba(9,9,9,0.18)] will-change-transform"
            />
            <div
              ref={planeCaptionRef}
              className="absolute bottom-14 left-12 lg:left-16 max-w-xl bg-white/85 backdrop-blur-md px-6 py-4 border border-[#E2E5E8] text-[#090909]"
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#123B58] mb-1">
                SEA, ROAD &amp; AIR CARGO RECONCILIATION
              </p>
              <p className="font-display text-lg lg:text-2xl font-bold uppercase tracking-tight leading-tight">
                AIR WAYBILLS. BILLS OF LADING. VERIFIED AS ONE RECORD.
              </p>
            </div>
          </div>

          {/* Smooth exit into white #FFFFFF ProductShowcase below */}
          <div ref={exitWhiteMaskRef} aria-hidden="true" className="absolute inset-0 bg-[#FFFFFF] z-40" />
        </div>
      </div>

      {/* ================= MOBILE (<768px): UNPINNED SEQUENTIAL EDITORIAL FLOW WITH ALL 5 ACTS ================= */}
      <div ref={mobileWrapRef} className="md:hidden divide-y divide-[#E2E5E8]">
        {/* Mobile Act 01: Opening & Container */}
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
          <div className="flex items-end justify-between border-b-4 border-[#090909] pt-2">
            <img src="/assets/reach-stacker.png" alt="Reach stacker" className="w-[56%] h-auto object-contain" />
            <img src="/assets/containers-stack.png" alt="Containers" className="w-[38%] h-auto object-contain" />
          </div>
        </div>

        {/* Mobile Act 02: Freight Truck */}
        <div id="mobile-act-2" className="bg-[#090909] text-white px-5 py-12 space-y-6 overflow-hidden">
          <img
            ref={mTruckRef}
            src="/assets/truck-side.png"
            alt="Freight truck"
            className="w-[82%] h-auto object-contain mx-auto will-change-transform"
          />
          <div className="space-y-2">
            <h2 className="font-display font-bold uppercase leading-[0.96] text-2xl">
              ONE MISMATCH <span className="text-[#AAB5BE]">CAN DELAY EVERYTHING.</span>
            </h2>
          </div>
          <div className="space-y-4">
            {TRUCK_PILLARS.map((p) => {
              const Icon = p.icon;
              return (
                <div key={p.code} className="border-t border-white/15 pt-3 space-y-1">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-[#3B82F6]" />
                    <p className="font-mono text-[11px] font-semibold uppercase text-white">{p.code}</p>
                  </div>
                  <p className="text-xs text-[#AAB5BE]">{p.detail}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Mobile Act 03: Road Turn */}
        <div id="mobile-act-3" className="bg-[#FFFFFF] px-5 py-12 space-y-6">
          <h2 className="font-display font-bold uppercase leading-[0.96] text-2xl text-[#090909]">
            CHECK EVERY DETAIL. BEFORE EVERY SUBMISSION.
          </h2>
          <div className="relative h-52 w-full overflow-hidden border border-[#E2E5E8] bg-[#FFFFFF]">
            <img src="/assets/road-turn.png" alt="Curved road route" className="w-full h-full object-cover" />
            <img
              ref={mRoadTruckRef}
              src="/assets/truck-top.png"
              alt="Overhead truck"
              className="w-28 h-auto object-contain absolute left-[12%] top-[18%] will-change-transform"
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

        {/* Mobile Act 04: Ocean & Cargo Ship */}
        <div className="relative bg-[#071B2C] text-white px-5 py-14 space-y-6 overflow-hidden">
          <img src="/assets/ocean.jpg" alt="" className="absolute inset-0 w-full h-full object-cover opacity-75" />
          <div className="relative z-10 space-y-6">
            <h2 className="font-display font-bold uppercase leading-[0.96] text-2xl text-center">
              TRADE MOVES FORWARD. <span className="text-[#3B82F6]">WITH TRADECHECK AI.</span>
            </h2>
            <div className="flex justify-center py-2">
              <img
                ref={mShipRef}
                src="/assets/ship-top.png"
                alt="Cargo vessel"
                style={{
                  WebkitMaskImage: "radial-gradient(ellipse 68% 82% at center, black 50%, transparent 94%)",
                  maskImage: "radial-gradient(ellipse 68% 82% at center, black 50%, transparent 94%)",
                }}
                className="w-28 h-auto object-contain will-change-transform"
              />
            </div>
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

        {/* Mobile Act 05: Clouds & Mandatory Air-Cargo Plane Transition */}
        <div className="relative bg-[#FFFFFF] px-5 py-14 overflow-hidden min-h-[260px] flex flex-col justify-between">
          <img
            src="/assets/clouds.jpg"
            alt="Clouds over sea lane"
            className="absolute inset-0 w-full h-full object-cover opacity-85"
          />
          <img
            ref={mPlaneRef}
            src="/assets/plane-top.png"
            alt="International air cargo jet"
            className="relative z-10 w-56 h-auto object-contain mx-auto my-2 will-change-transform"
          />
          <div className="relative z-20 bg-white/90 backdrop-blur-sm border border-[#E2E5E8] p-4 space-y-1">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#123B58] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#3B82F6]" />
              MULTIMODAL CONTINUITY
            </p>
            <p className="font-display text-sm font-bold uppercase text-[#090909]">
              AIR WAYBILLS &amp; BILLS OF LADING VERIFIED BEFORE DEPARTURE.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
