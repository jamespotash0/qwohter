import { Check, Circle } from '@phosphor-icons/react';
import { getPasswordStrength, type PasswordStrength } from '@/utils/validation';
import { cn } from '@/lib/utils';

const LEVELS = {
  weak: { color: 'bg-red-600', label: 'Weak', segments: 1 },
  fair: { color: 'bg-amber-500', label: 'Fair', segments: 2 },
  good: { color: 'bg-green-600', label: 'Good', segments: 3 },
  strong: { color: 'bg-green-700', label: 'Strong', segments: 4 },
} as const;

const REQUIREMENTS: [keyof PasswordStrength['requirements'], string][] = [
  ['length', '8 or more characters'],
  ['uppercase', 'Uppercase letter'],
  ['lowercase', 'Lowercase letter'],
  ['number', 'Number'],
  ['special', 'Symbol, like ! or #'],
];

export const PasswordStrengthMeter = ({ password }: { password: string }) => {
  if (!password) return <p className="text-xs text-[var(--content-muted-text)]">Use 8 or more characters with uppercase, lowercase, a number and a symbol.</p>;
  const { level, requirements } = getPasswordStrength(password);
  const { color, label, segments } = LEVELS[level];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1" aria-hidden>
          {[0, 1, 2, 3].map(i => <span key={i} className={cn('h-1 flex-1 rounded-full transition-colors duration-200', i < segments ? color : 'bg-[var(--line)]')} />)}
        </div>
        <span className="text-xs font-medium text-[var(--content-header-text)]">{label}</span>
      </div>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        {REQUIREMENTS.map(([key, text]) => {
          const met = requirements[key];
          const Icon = met ? Check : Circle;
          return (
            <li key={key} className={cn('flex items-center gap-2 text-xs transition-colors', met ? 'text-[var(--content-header-text)]' : 'text-[var(--content-muted-text)]')}>
              <Icon className={cn('h-3.5 w-3.5 shrink-0', met && 'text-green-700 dark:text-green-400')} aria-label={met ? 'Done' : 'Missing'} /> {text}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
