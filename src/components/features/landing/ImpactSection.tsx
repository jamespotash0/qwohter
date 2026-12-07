import React from "react";

const FMI = { name: "FMI and PlanGrid, 2018", href: "https://www.autodesk.com/blogs/construction/construction-disconnected-fmi-report/" };
const HBR = { name: "Harvard Business Review, 2022", href: "https://hbr.org/2022/08/how-much-time-and-energy-do-we-waste-toggling-between-applications" };

// Published figures only, each with its source. Wording stays inside what the study measured.
const INDUSTRY = [
  { value: "14+ hours", text: "a week per person in construction goes to finding information, settling conflicts and fixing mistakes.", source: FMI },
  { value: "48%", text: "of construction rework comes from poor project data and miscommunication.", source: FMI },
  { value: "4 hours", text: "a week per person goes to refocusing after switching between apps.", source: HBR },
];

// From current users, per James (2026-12-07). Keep the evidence behind them on file.
const RESULTS = [
  { value: "50%+", text: "fewer quoting errors" },
  { value: "2.5x", text: "quoting output" },
];

/** What scattered work costs the industry, beside what changes with Qwohter. */
export const ImpactSection = (): React.JSX.Element => (
  <section className="w-full bg-[#FFFEFA] px-3 sm:px-5" style={{ fontFamily: 'Urbanist, sans-serif' }}>
    <div className="rounded-[20px] bg-[url(/images/landing/contact-hero-bg.svg)] bg-cover bg-center px-5 py-16 sm:rounded-[30px] sm:px-10 sm:py-24 lg:py-[120px]">
      <div className="mx-auto max-w-[1286px]">
        <h2 className="mb-10 text-center text-fluid-3xl font-semibold text-balance text-[#2A2828] lg:mb-[50px]">Your team is losing hours it could spend quoting</h2>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
          <div className="rounded-xl bg-white px-6 py-2 sm:px-8">
            <h3 className="pb-1 pt-5 text-fluid-base font-semibold text-[#6F6863]">Across the industry</h3>
            <dl>
              {INDUSTRY.map(({ value, text, source }) => (
                <div key={value} className="grid gap-x-6 gap-y-1 border-b border-[#E8E1D7] py-5 last:border-b-0 sm:grid-cols-[240px_minmax(0,1fr)] sm:items-center">
                  <dt className="whitespace-nowrap text-fluid-2xl font-semibold tracking-tight text-[#2A2828]">{value}</dt>
                  <dd className="text-fluid-base leading-normal text-pretty text-[#4A4542]">
                    {text}{' '}
                    <a href={source.href} target="_blank" rel="noopener noreferrer" className="mt-1 block text-sm text-[#6F6863] underline decoration-[#D9CFC2] underline-offset-4 hover:text-[#B9472C]">{source.name}</a>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex flex-col rounded-xl bg-[#2A2828] px-6 py-7 text-white sm:px-8">
            <h3 className="text-fluid-base font-semibold text-[#F9A88F]">With Qwohter</h3>
            <dl className="flex flex-1 flex-col justify-evenly gap-6 pt-5">
              {RESULTS.map(({ value, text }) => (
                <div key={value} className="flex flex-col">
                  <dt className="order-2 mt-2 text-fluid-lg text-white/80">{text}</dt>
                  <dd className="text-[clamp(2.75rem,2rem+2.4vw,4.5rem)] font-semibold leading-none tracking-tight">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="pt-6 text-sm text-white/60">Based on current Qwohter users</p>
          </div>
        </div>
      </div>
    </div>
  </section>
);
