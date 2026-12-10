import { cn } from '@/lib/utils';

type StepType = 'auth' | 'signup-recovery' | 'verify-otp' | 'organization' | 'company-info' | 'subscription';

interface OnboardingProgressProps {
  currentStep: StepType;
  isSignUp: boolean;
  isInvitee?: boolean;
}

const SHORT: [StepType, string][] = [['auth', 'Account'], ['verify-otp', 'Verify']];
const FULL: [StepType, string][] = [...SHORT, ['organization', 'Organization'], ['company-info', 'Details']];

export const OnboardingProgress = ({ currentStep, isSignUp, isInvitee = false }: OnboardingProgressProps) => {
  // Past the login, only company setup is left to show; Google may have skipped Account and Verify.
  const settingUp = currentStep === 'organization' || currentStep === 'company-info';
  const steps = settingUp ? FULL.slice(2) : isInvitee ? SHORT : isSignUp ? FULL : [['auth', 'Sign in'] as const, SHORT[1]!];
  const current = steps.findIndex(([key]) => key === currentStep);

  return (
    <ol className="flex gap-2">
      {steps.map(([key, label], i) => (
        <li key={key} aria-current={i === current ? 'step' : undefined} className="min-w-0 flex-1">
          <span className="block h-1 overflow-hidden rounded-full bg-[var(--line)]">
            <span className={cn('block h-full origin-left rounded-full bg-[var(--brand-coral)] transition-transform duration-500 ease-out motion-reduce:transition-none', i > current && 'scale-x-0')} />
          </span>
          <span className={cn('mt-2 block truncate text-xs', i === current ? 'font-medium text-[var(--content-header-text)]' : 'text-[var(--content-muted-text)]')}>
            {label}{i < current && <span className="sr-only"> (done)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
};
