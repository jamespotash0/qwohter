/** Phone-width top bar. On desktop the logo, bell and account menu live in the sidebar. */

import { List } from "@phosphor-icons/react";
import { NotificationBell } from "@/components/common/NotificationBell";
import { QwohterLogo } from "@/components/common/QwohterLogo";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { AccountAvatar, ProfileMenu, useAccountSummary } from "./ProfileMenu";

export function AppTopBar({ onLogout }: { onLogout: () => void }) {
  const { initials } = useAccountSummary();
  return (
    <header className="flex h-14 flex-shrink-0 items-center gap-2 px-4 md:hidden">
      <SidebarTrigger className="h-9 w-9">
        <List size={20} />
      </SidebarTrigger>
      <QwohterLogo size="sm" />
      <div className="ml-auto flex items-center gap-1">
        <NotificationBell />
        <ProfileMenu
          onLogout={onLogout}
          trigger={
            <button
              type="button"
              aria-label="Account menu"
              className="rounded-full p-1 transition-colors hover:bg-[var(--sidebar-nav-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40"
            >
              <AccountAvatar initials={initials} />
            </button>
          }
        />
      </div>
    </header>
  );
}
