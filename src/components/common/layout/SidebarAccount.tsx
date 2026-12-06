/** Sidebar dock: notifications and the account menu, pinned to the bottom of the rail. */

import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { Bell } from "@phosphor-icons/react";
import { useSidebar } from "@/components/ui/sidebar";
import { NotificationBell } from "@/components/common/NotificationBell";
import { cn } from "@/lib/utils";
import { AccountAvatar, ProfileMenu, useAccountSummary } from "./ProfileMenu";
import { SLIDE } from "./sidebarMotion";

// Bell and account are two separate targets, plain at rest; the container shows on hover or while its menu is open.
const BOX =
  "group/item relative flex h-12 w-full items-center gap-3 overflow-hidden pr-3 text-left rounded-[var(--sidebar-nav-border-radius)] text-[var(--sidebar-nav-text)] transition-colors duration-[120ms] hover:bg-[var(--sidebar-nav-bg-hover)] hover:text-[var(--sidebar-nav-text-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40 data-[state=open]:bg-[var(--sidebar-nav-bg-hover)]";

function useFade() {
  const { state } = useSidebar();
  return state === "collapsed" ? "opacity-0 -translate-x-1" : "opacity-100 translate-x-0";
}

const BellRow = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button"> & { unread: number }>(
  ({ unread, ...props }, ref) => {
    const { state } = useSidebar();
    // Expanded: a square box beside the account box. Collapsed: stacked above it, icon on the rail axis.
    const shape = state === "collapsed" ? "pl-[15px]" : "order-last w-12 flex-shrink-0 justify-center p-0";
    return (
      <button
        ref={ref}
        type="button"
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
        className={cn(BOX, shape)}
        {...props}
      >
        <span className="relative flex-shrink-0">
          <Bell size={18} weight={unread > 0 ? "fill" : "regular"} className="text-[var(--sidebar-icon-default)] group-hover/item:text-[var(--sidebar-icon-hover)]" />
          {unread > 0 && (
            <span aria-hidden className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--sidebar-user-avatar-bg)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white ring-2 ring-[var(--sidebar-bg)]">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </span>
      </button>
    );
  }
);
BellRow.displayName = "BellRow";

const AccountRow = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>((props, ref) => {
  const { state } = useSidebar();
  const fade = useFade();
  const { name, initials, roleLabel } = useAccountSummary();
  return (
    // 28px avatar centred on the 32px axis: 15 + 18/2 - 28/2 = 10px inset.
    <button ref={ref} type="button" aria-label="Account menu" className={cn(BOX, "min-w-0 pl-[10px]", state === "expanded" && "flex-1")} {...props}>
      <AccountAvatar initials={initials} size={28} />
      <span className={`min-w-0 flex-1 leading-tight ${SLIDE} ${fade}`}>
        <span className="block truncate text-sm font-medium text-[var(--sidebar-nav-text-hover)]">{name}</span>
        <span className="block truncate text-xs text-[var(--sidebar-nav-text)] opacity-80">{roleLabel}</span>
      </span>
    </button>
  );
});
AccountRow.displayName = "AccountRow";

export function SidebarAccount({ onLogout, onMenuOpenChange }: { onLogout: () => void; onMenuOpenChange: (open: boolean) => void }) {
  const { state } = useSidebar();
  return (
    <div className={`flex gap-2 px-2 pb-3 pt-2 ${state === "collapsed" ? "flex-col" : "items-center"}`}>
      <NotificationBell side="right" align="end" onOpenChange={onMenuOpenChange} trigger={(unread) => <BellRow unread={unread} />} />
      <ProfileMenu onLogout={onLogout} side="right" align="end" onOpenChange={onMenuOpenChange} trigger={<AccountRow />} />
    </div>
  );
}
