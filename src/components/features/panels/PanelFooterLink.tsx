// The link at the foot of a panel to its full page.
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from '@phosphor-icons/react';

export function PanelFooterLink({ to, children }: { to: string; children: string }) {
  const navigate = useNavigate();
  return (
    <div className="flex-shrink-0 border-t border-[var(--line)] p-2">
      <button
        onClick={() => navigate(to)}
        className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[var(--radius-menu-item)] text-sm font-medium text-[var(--brand-coral-ink)] transition-colors hover:bg-[var(--accent-cream)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40"
      >
        {children}
        <ArrowRight size={14} aria-hidden />
      </button>
    </div>
  );
}
