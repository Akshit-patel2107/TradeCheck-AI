"use client";

import React, { useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { Navbar } from "@/components/Navbar";
import { CinematicStory } from "@/components/home/CinematicStory";
import { ProductShowcase } from "@/components/home/ProductShowcase";
import { WorkflowSection } from "@/components/home/WorkflowSection";
import { FinalCTA } from "@/components/home/FinalCTA";

gsap.registerPlugin(ScrollTrigger);

export default function HomePage() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) return;

    const lenis = new Lenis({
      lerp: 0.08,
      smoothWheel: true,
    });
    const onScroll = () => ScrollTrigger.update();
    lenis.on("scroll", onScroll);

    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    const onResize = () => ScrollTrigger.refresh();
    const onScrollTo = (e: Event) => {
      const top = (e as CustomEvent<{ top: number }>).detail?.top;
      if (typeof top === "number") {
        lenis.scrollTo(top, { duration: 1.0 });
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("tc-scroll-to", onScrollTo);

    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("tc-scroll-to", onScrollTo);
      gsap.ticker.remove(tick);
      lenis.off("scroll", onScroll);
      lenis.destroy();
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#090909]">
      <Navbar />
      <main>
        <CinematicStory />
        <ProductShowcase />
        <WorkflowSection />
        <FinalCTA />
      </main>
    </div>
  );
}
