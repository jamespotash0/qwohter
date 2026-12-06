/** Sidebar dock: notifications and the account menu, pinned to the bottom of the rail. */

import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { Bell } from "@phosphor-icons/react";
import { useSidebar } from "@/components/ui/sidebar";
import { NotificationBell } from "@/components/common/NotificationBell";
import { AccountAvatar, ProfileMenu, useAccountSummary } from "./ProfileMenu";
import { SLIDE } from "./sidebarMotion";

// Same shape as a nav row, so the dock reads as part of the rail.
const ROW =
  "group/item relative flex h-10 w-full items-center gap-3 overflow-hidden pr-3 text-left rounded-[var(--sidebar-nav-border-radius)] text-[var(--sidebar-nav-text)] transition-colors duration-[120ms] hover:bg-[var(--sidebar-nav-bg-hover)] hover:text-[var(--sidebar-nav-text-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40 data-[state=open]:bg-[var(--sidebar-nav-bg-hover)]";

function useFade() {
  const { state } = useSidebar();
  return state === "collapsed" ? "opacity-0 -translate-x-1" : "opacity-100 translate-x-0";
}

const BellRow = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button"> & { unread: number }>(
  ({ unread, ...props }, ref) => {
    const fade = useFade();
    return (
      <button
        ref={ref}
        type="button"
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
        // Icon left inset keeps the bell centred on the rail's 32px axis, like the nav icons.
        className={`${ROW} pl-[15px]`}
        {...props}
      >
        <span className="relative flex-shrink-0">
          <Bell size={18} weight={unread > 0 ? "fill" : "regular"} className="text-[var(--sidebar-icon-default)] group-hover/item:text-[var(--sidebar-icon-hover)]" />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-[var(--brand-coral)] ring-2 ring-[var(--sidebar-bg)]" />
          )}
        </span>
        <span className={`flex-1 text-sm tracking-tight whitespace-nowrap ${SLIDE} ${fade}`}>Notifications</span>
        {unread > 0 && (
          <span className={`rounded-full bg-[var(--brand-coral)] px-1.5 text-xs font-medium leading-5 text-white tabular-nums ${SLIDE} ${fade}`}>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
    );
  }
);
BellRow.displayName = "BellRow";

const AccountRow = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>((props, ref) => {
  const fade = useFade();
  const { name, initials, roleLabel } = useAccountSummary();
  return (
    // 28px avatar centred on the 32px axis: 15 + 18/2 - 28/2 = 10px inset.
    <button ref={ref} type="button" aria-label="Account menu" className={`${ROW} h-12 pl-[10px]`} {...props}>
      <AccountAvatar initials={initials} size={28} />
      <span className={`min-w-0 flex-1 leading-tight ${SLIDE} ${fade}`}>
        <span className="block truncate text-sm font-medium text-[var(--sidebar-nav-text-hover)]">{name}</span>
        <span className="block truncate text-xs text-[var(--sidebar-nav-text)]">{roleLabel}</span>
      </span>
    </button>
  );
});
AccountRow.displayName = "AccountRow";

export function SidebarAccount({ onLogout, onMenuOpenChange }: { onLogout: () => void; onMenuOpenChange: (open: boolean) => void }) {
  return (
    <div className="flex flex-col gap-1 px-2 pb-3 pt-2">
      <NotificationBell side="right" align="end" onOpenChange={onMenuOpenChange} trigger={(unread) => <BellRow unread={unread} />} />
      <ProfileMenu onLogout={onLogout} side="right" align="end" onOpenChange={onMenuOpenChange} trigger={<AccountRow />} />
    </div>
  );
}
