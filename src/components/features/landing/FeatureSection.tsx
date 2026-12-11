import React from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { SectionContainer } from "./SectionContainer";

const PARTS = [
  {
    name: "Quoting",
    text: "Bring in the manufacturer's quote, price it and get it signed online. When something changes, update the price without starting over.",
    image: "app-quoting",
    alt: "A quote priced by chat, with cost, profit and margin, beside the finished proposal",
  },
  {
    name: "Project Management",
    text: "A won quote becomes a project. Track deliveries, schedule installers and handle changes where the whole team can see them.",
    image: "app-projects",
    alt: "A board of won projects, sorted by stage",
  },
  {
    name: "Analytics",
    text: "See what you've quoted, what you've won and what you made on it, without building a report.",
    image: "app-analytics",
    alt: "Revenue, win rate and open pipeline, with charts of value quoted and profit over the year",
  },
];

/** The parts of the platform: text tabs on top, the matching screen crossfading below. */
export const FeatureSection = (): React.JSX.Element => (
  <section className="w-full bg-[#FFFEFA] pb-16 sm:pb-24 lg:pb-[120px]" style={{ fontFamily: 'Urbanist, sans-serif' }}>
    <SectionContainer width="full">
      <h2 className="mb-8 text-center text-fluid-3xl font-semibold text-balance text-[#2A2828]">One project, one place, start to finish</h2>
      <Tabs.Root defaultValue={PARTS[0]!.name}>
        <Tabs.List aria-label="Parts of the platform" className="mx-auto flex w-fit max-w-full gap-2 border-b border-[#E8E1D7] sm:gap-6">
          {PARTS.map(({ name }) => (
            <Tabs.Trigger
              key={name}
              value={name}
              className="relative -mb-px min-h-[44px] whitespace-nowrap px-2 text-sm font-semibold text-[#5A534F] transition-colors duration-300 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-center after:scale-x-0 after:bg-[#EE6C4D] after:transition-transform after:duration-300 after:ease-out hover:text-[#2A2828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:text-[#2A2828] data-[state=active]:after:scale-x-100 motion-reduce:after:transition-none sm:text-fluid-base md:min-h-[48px]"
            >
              {name}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {/* Stacked and kept mounted, so switching fades instead of flashing or changing the page's height. */}
        <div className="mx-auto mt-8 grid max-w-[1286px]">
          {PARTS.map(({ name, text, image, alt }) => (
            <Tabs.Content
              key={name}
              value={name}
              forceMount
              className="col-start-1 row-start-1 flex flex-col rounded-lg transition-[opacity,transform,visibility] duration-500 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:z-10 data-[state=inactive]:invisible data-[state=inactive]:translate-y-2 data-[state=inactive]:opacity-0 data-[state=inactive]:duration-300 motion-reduce:transition-none motion-reduce:data-[state=inactive]:translate-y-0"
            >
              <p className="mx-auto mb-10 max-w-[800px] flex-1 text-center text-fluid-base leading-normal text-balance text-[#5A534F]">{text}</p>
              <img
                src={`/images/landing/${image}.webp`} alt={alt} width={2880} height={1700}
                className="h-auto w-full rounded-lg border border-[#E8E1D7] bg-white shadow-[0_20px_50px_-28px_rgba(42,40,40,0.3)]"
              />
            </Tabs.Content>
          ))}
        </div>
      </Tabs.Root>
    </SectionContainer>
  </section>
);
