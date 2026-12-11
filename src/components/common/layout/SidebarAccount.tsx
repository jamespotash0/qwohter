/** Sidebar dock: notifications and the account menu, pinned to the bottom of the rail. */

import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { Bell } from "@phosphor-icons/react";
import { useSidebar } from "@/components/ui/sidebar";
import { useBell } from "@/components/common/NotificationBell";
import { cn } from "@/lib/utils";
import { AccountAvatar, ProfileMenu, useAccountSummary } from "./ProfileMenu";
import { SLIDE } from "./sidebarMotion";

// Bell and account are two rows, plain at rest; the container shows on hover or while its menu is open.
const BOX =
  "group/item relative flex h-12 w-full items-center gap-3 overflow-hidden pr-3 text-left rounded-[var(--sidebar-nav-border-radius)] text-[var(--sidebar-nav-text)] transition-colors duration-[120ms] hover:bg-[var(--sidebar-nav-bg-hover)] hover:text-[var(--sidebar-nav-text-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40 data-[state=open]:bg-[var(--sidebar-nav-bg-hover)]";

function useFade() {
  const { state } = useSidebar();
  return state === "collapsed" ? "opacity-0 -translate-x-1" : "opacity-100 translate-x-0";
}

// A row of its own above the account, so the bell never squeezes the name.
function BellRow() {
  const fade = useFade();
  const { unread, badge, buttonProps } = useBell();
  return (
    <button className={cn(BOX, "h-10 pl-[15px]")} {...buttonProps}>
      <span className="relative flex-shrink-0">
        <Bell size={18} weight={unread > 0 ? "fill" : "regular"} className="text-[var(--sidebar-icon-default)] group-hover/item:text-[var(--sidebar-icon-hover)]" />
        {unread > 0 && (
          <span aria-hidden className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--sidebar-user-avatar-bg)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white ring-2 ring-[var(--sidebar-bg)]">
            {badge}
          </span>
        )}
      </span>
      <span className={`truncate text-sm ${SLIDE} ${fade}`}>Notifications</span>
    </button>
  );
}

const AccountRow = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>((props, ref) => {
  const fade = useFade();
  const { name, initials, roleLabel } = useAccountSummary();
  return (
    // 28px avatar centred on the 32px axis: 15 + 18/2 - 28/2 = 10px inset.
    <button ref={ref} type="button" aria-label="Account menu" className={cn(BOX, "min-w-0 pl-[10px]")} {...props}>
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
  return (
    <div className="flex flex-col gap-1 px-2 pb-3 pt-2">
      <BellRow />
      <ProfileMenu onLogout={onLogout} side="right" align="end" onOpenChange={onMenuOpenChange} trigger={<AccountRow />} />
    </div>
  );
}
