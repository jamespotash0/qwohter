/** The frame around sign-in, onboarding and password reset. Built from the app's own tokens and controls. */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CircleNotch } from '@phosphor-icons/react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { QwohterMark } from '@/components/features/dashboard/QwohterMark';
import { cn } from '@/lib/utils';

// Same cascade as the dashboard's arrival.
const at = (ms: number) => ({ '--d': `${ms}ms` }) as React.CSSProperties;

const Logo = ({ className }: { className?: string }) => (
  <Link to="/" className={cn('inline-block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4', className)}>
    <img src="/logos/New_Landing_Page_Logo_DarkonLightBackground.svg" alt="Qwohter home" className="h-7 w-auto dark:hidden" />
    <img src="/logos/New_Landing_Page_Logo_LightonDarkBackground.svg" alt="Qwohter home" className="hidden h-7 w-auto dark:block" />
  </Link>
);

const DEFAULT_HEADLINE: [string, string] = ['The all-in-one tool to automate', 'proposals, billing, and management.'];

interface Props {
  title: string;
  subtitle?: ReactNode;
  /** Sits above the title: the onboarding steps. */
  progress?: ReactNode;
  wide?: boolean;
  /** The brand panel's two lines. */
  headline?: [string, string];
  children: ReactNode;
}

export const AuthShell = ({ title, subtitle, progress, wide, headline = DEFAULT_HEADLINE, children }: Props) => (
  <div className="grid min-h-dvh bg-[var(--content-bg)] text-[var(--content-body-text)] lg:grid-cols-[42%_minmax(0,1fr)] xl:grid-cols-[45%_minmax(0,1fr)]">
    {/* Brand panel: always light, in the marketing site's font. */}
    <aside className="relative hidden flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#FFFEFA] via-[#FFF9F7] to-[#FFE8E3] p-10 [font-family:Urbanist,sans-serif] lg:flex xl:p-12">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div className="absolute right-[-150px] top-[-100px] h-[500px] w-[500px] rounded-full bg-[#EE6C4D] opacity-40 blur-[100px]" />
        <div className="absolute bottom-[-100px] left-[-100px] h-[400px] w-[400px] rounded-full bg-[#F7C4BB] opacity-30 blur-[80px]" />
      </div>
      <div className="relative z-10 max-w-[600px] px-4 text-center">
        <Link to="/" className="mb-8 inline-block">
          <img src="/logos/New_Landing_Page_Logo_DarkonLightBackground.svg" alt="Qwohter home" className="h-[42px] w-auto" />
        </Link>
        <p className="mb-8 text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-[#171717] xl:text-[32px]">{headline[0]}<br />{headline[1]}</p>
        <div className="border-t border-[#171717]/10 pt-6 text-sm">
          <p className="mb-3 text-[#171717]/50">Trusted by companies in these industries</p>
          <p className="text-[#171717]/70">Construction · Landscaping · HVAC · Roofing · Electrical · Plumbing</p>
        </div>
      </div>
    </aside>
    <div className="flex min-w-0 flex-col">
      <header className="px-6 pt-6 lg:hidden"><Logo /></header>
      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className={cn('w-full', wide ? 'max-w-xl' : 'max-w-sm')}>
          {progress && <div className="mb-8">{progress}</div>}
          {/* Keyed so each step arrives the way the dashboard does. */}
          <div key={title}>
            <QwohterMark size={36} entering />
            <h1 className="ask-rise mt-6 text-2xl font-semibold tracking-tight text-[var(--content-header-text)]">{title}</h1>
            {subtitle && <p className="ask-rise mt-2 text-base text-[var(--content-muted-text)]" style={at(60)}>{subtitle}</p>}
            <div className="ask-rise mt-8" style={at(120)}>{children}</div>
          </div>
        </div>
      </main>
    </div>
  </div>
);

/** Full-width button that keeps its size while it works. */
export const AuthButton = ({ busy, busyLabel, children, disabled, className, ...props }: ButtonProps & { busy?: boolean; busyLabel?: string }) => (
  <Button className={cn('ask-press w-full', className)} disabled={busy || disabled} {...props}>
    {busy ? <><CircleNotch className="animate-spin" aria-hidden />{busyLabel}</> : children}
  </Button>
);

export const authLink = 'rounded-sm text-sm font-medium text-[var(--brand-coral-ink)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const SupportLine = () => (
  <p className="text-center text-[10px] text-[var(--content-muted-text)]">Need help? <a href="mailto:info@qwohter.com" className={cn(authLink, 'text-[10px]')}>info@qwohter.com</a></p>
);
