import React from "react";
import { Button } from "@/components/ui/button";
import { LandingNav } from "./LandingNav";

interface HeroSectionProps {
  activeSection: string;
  onGetDemo: () => void;
  onRipple: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

export const HeroSection = ({ activeSection, onGetDemo, onRipple }: HeroSectionProps): React.JSX.Element => {
  return (
    <section className="w-full bg-[#FFFEFA] px-3 sm:px-[20px] pt-3 sm:pt-[20px] pb-3 sm:pb-[20px]">
      <LandingNav activeSection={activeSection} onGetDemo={onGetDemo} onRipple={onRipple} />

      <div className="w-full flex flex-col bg-[linear-gradient(180deg,#2A2828_0%,#332F2E_16.647%,#433D3B_33.767%,#544B48_48.235%,#6E605B_62.943%,#947F77_74.759%,#FFFEFA_100%)] rounded-[20px] sm:rounded-[30px] px-4 sm:px-5 pt-5 pb-0 relative overflow-hidden">
        {/* Decorative gradient blurs — sized in vw so they scale with the
            viewport instead of being cropped out of a fixed 2093px box. */}
        <div className="absolute bottom-[-15vw] left-1/2 -translate-x-1/2 w-[145vw] h-[70vw] opacity-60 pointer-events-none">
          <div className="absolute top-[26%] left-[5%] w-[91%] h-[93%] bg-[#EE6C4D] rounded-[50%] blur-[105px] opacity-50 rotate-[-17.73deg]" />
          <div className="absolute top-[41%] left-[11%] w-[76%] h-[73%] bg-[#F9A88F] rounded-[50%] blur-[105px] opacity-50 rotate-[-17.73deg]" />
          <div className="absolute top-[40%] left-[10%] w-[71%] h-[73%] bg-[#F7F2E9] rounded-[50%] blur-[105px] opacity-50 rotate-[-17.73deg]" />
        </div>

        {/* Spacer clearing the fixed header */}
        <div className="h-[40px] md:h-[60px]" />

        <div
          className="w-full max-w-[1520px] mx-auto flex flex-col items-center gap-6 sm:gap-[30px] translate-y-[-1rem] animate-fade-in-delay opacity-0 relative z-10 pt-16 sm:pt-24 lg:pt-[150px]"
          style={{ '--animation-delay': '200ms' } as React.CSSProperties}
        >
          <div className="flex flex-col w-full items-center gap-4 sm:gap-5">
            {/* Hero Title — fluid size, wraps freely */}
            <h1
              className="bg-[linear-gradient(180deg,#FFFFFF_0%,#F9D5C8_100%)] [-webkit-background-clip:text] bg-clip-text [-webkit-text-fill-color:transparent] [text-fill-color:transparent] text-fluid-hero pb-2 text-center text-balance sm:max-w-[30ch] translate-y-[-1rem] animate-fade-in-delay opacity-0"
              style={{
                fontFamily: 'Urbanist, sans-serif',
                fontWeight: 500,
                '--animation-delay': '400ms'
              } as React.CSSProperties}
            >
              {/* Lines break between sentences, not inside one. */}
              <span className="inline-block">Quote faster.</span> <span className="inline-block">Manage every job.</span>{' '}
              <span className="inline-block">Run your business smarter.</span>
            </h1>

            <p
              className="w-full max-w-[800px] text-white text-fluid-base text-center text-balance px-2 translate-y-[-1rem] animate-fade-in-delay opacity-0"
              style={{
                fontFamily: 'Urbanist, sans-serif',
                fontWeight: 400,
                '--animation-delay': '600ms'
              } as React.CSSProperties}
            >
              From manufacturer's quote to signed proposal in minutes, and every job after it in one place.
            </p>
          </div>

          {/* CTA Button */}
          <Button
            onClick={(e) => {
              onRipple(e);
              onGetDemo();
            }}
            className="h-auto min-h-[48px] inline-flex gap-[5px] bg-[#ee6c4d] items-center justify-center px-[30px] py-2.5 rounded-3xl hover:bg-[#ee6c4d]/90 transition-colors translate-y-[-1rem] animate-fade-in-delay opacity-0"
            style={{ '--animation-delay': '800ms' } as React.CSSProperties}
          >
            <span
              className="text-white text-fluid-sm tracking-[0] leading-6 whitespace-nowrap"
              style={{
                fontFamily: 'Urbanist, sans-serif',
                fontWeight: 600,
              }}
            >
              Request a Demo
            </span>
          </Button>
        </div>

        {/* Same edges as the Features screens: undo the hero's 2.5rem padding, take the sections' gutter. */}
        <img
          className="w-full sm:w-[min(100%,calc(100%_+_5rem_-_2*clamp(1.25rem,5vw,4.5rem)))] max-w-[1286px] h-auto mx-auto translate-y-[-1rem] animate-fade-in-delay opacity-0 relative z-10 mt-12 sm:mt-20 lg:mt-[120px] rounded-t-[12px] sm:rounded-t-[24px] border-[3px] sm:border-8 border-b-0 sm:border-b-0 border-white/25 bg-clip-padding"
          alt="The Qwohter dashboard, with a box to ask a question or drop in a manufacturer quote"
          src="/images/landing/app-dashboard.webp"
          width={2880}
          height={1520}
          style={{
            '--animation-delay': '1000ms',
            // Bottom of the screenshot dissolves into the page instead of ending at the section's edge.
            maskImage: 'linear-gradient(to bottom, #000 55%, transparent 100%)',
            WebkitMaskImage: 'linear-gradient(to bottom, #000 55%, transparent 100%)',
          } as React.CSSProperties}
        />
      </div>
    </section>
  );
};
