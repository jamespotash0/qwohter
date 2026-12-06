/** The account menu: who you are, trial status, profile, settings, sign out. Used by the sidebar and the mobile top bar. */

import { useMemo, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Clock, Gear, SignOut, UserCircle } from "@phosphor-icons/react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTrialStatus } from "@/hooks/useTrialStatus";
import { useUser, useProfile } from "@/auth";
import { useCurrentOrganization, useOrganizationMembers } from "@/hooks/queries/useOrganization";

export function useAccountSummary() {
  const user = useUser();
  const { data: profile } = useProfile(user?.id);
  const { organization, role } = useCurrentOrganization(user?.id || "");
  const { data: members = [] } = useOrganizationMembers(organization?.id || "", !!organization?.id);

  return useMemo(() => {
    const name = profile?.full_name || user?.email || "User";
    const initials = profile?.full_name
      ? profile.full_name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)
      : (user?.email?.slice(0, 2).toUpperCase() ?? "U");
    const member = members.find((m) => m.user_id === user?.id);
    // Department is the more specific label when set.
    const roleLabel = member?.department || role || "Member";
    return { name, initials, roleLabel, email: profile?.email || user?.email || "", role, organizationId: organization?.id };
  }, [profile?.full_name, profile?.email, user?.email, user?.id, members, role, organization?.id]);
}

export function AccountAvatar({ initials, size = 32 }: { initials: string; size?: number }) {
  return (
    <Avatar className="flex-shrink-0" style={{ width: size, height: size }}>
      <AvatarFallback className="bg-[var(--sidebar-user-avatar-bg)] text-white text-xs font-semibold">
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}

interface Props {
  onLogout: () => void;
  trigger: ReactNode;
  side?: "right" | "bottom" | "top";
  align?: "start" | "end";
  onOpenChange?: (open: boolean) => void;
}

export function ProfileMenu({ onLogout, trigger, side = "bottom", align = "end", onOpenChange }: Props) {
  const navigate = useNavigate();
  const { name, initials, roleLabel, email, role, organizationId } = useAccountSummary();
  const { trialDaysRemaining, inGracePeriod, graceDaysRemaining } = useTrialStatus(organizationId);
  const canManageBilling = role === "Owner" || role === "Admin";

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align} sideOffset={8} className="w-72">
        <div className="flex items-center gap-3 px-2 py-2">
          <AccountAvatar initials={initials} size={36} />
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5 min-w-0">
              <p className="text-sm font-medium truncate">{name}</p>
              <span className="flex-shrink-0 px-1.5 py-0.5 rounded-[var(--radius-menu-item)] text-xs font-medium uppercase tracking-wide bg-[var(--content-table-row-selected)] text-[var(--sidebar-icon-active)]">
                {roleLabel}
              </span>
            </div>
            <p className="text-xs text-[var(--content-muted-text)] truncate">{email}</p>
          </div>
        </div>
        <DropdownMenuSeparator />

        {canManageBilling && trialDaysRemaining !== null && (
          <>
            <div className="px-2 py-2">
              <div className="rounded-[var(--radius-menu)] border border-coral/20 bg-coral/10 p-3">
                <div className="flex items-center gap-2 mb-1 text-[var(--content-header-text)]">
                  <Clock size={14} />
                  <span className="text-xs font-semibold">Free trial</span>
                </div>
                <p className="text-xs text-[var(--content-muted-text)]">
                  {trialDaysRemaining} {trialDaysRemaining === 1 ? "day" : "days"} remaining
                </p>
                <button
                  onClick={() => navigate("/settings?tab=billing")}
                  className="w-full mt-2 h-8 rounded-[var(--radius-menu-item)] bg-coral text-xs font-medium text-white hover:bg-coral-dark transition-colors"
                >
                  Manage plan
                </button>
              </div>
            </div>
            <DropdownMenuSeparator />
          </>
        )}

        {canManageBilling && inGracePeriod && (
          <>
            <div className="px-2 py-2">
              <div className="rounded-[var(--radius-menu)] border border-red-200 bg-red-50 p-3 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                <div className="flex items-center gap-2 mb-1">
                  <Clock size={14} />
                  <span className="text-xs font-semibold">Trial expired</span>
                </div>
                <p className="text-xs">
                  Grace period: {graceDaysRemaining} {graceDaysRemaining === 1 ? "day" : "days"} left
                </p>
                <button
                  onClick={() => navigate("/settings?tab=billing&upgrade=true")}
                  className="w-full mt-2 h-8 rounded-[var(--radius-menu-item)] text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
                >
                  Add Payment Method
                </button>
              </div>
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem className="cursor-pointer" onClick={() => navigate("/settings?tab=profile")}>
          <UserCircle size={16} className="mr-2" />
          Profile
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" onClick={() => navigate("/settings")}>
          <Gear size={16} className="mr-2" />
          Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="cursor-pointer text-red-600 focus:text-red-600 dark:text-red-400"
          onClick={onLogout}
        >
          <SignOut size={16} className="mr-2" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
