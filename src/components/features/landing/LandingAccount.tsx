/** The signed-in visitor's account on the marketing nav: initials, then a menu to open the app or sign out. */

import { useNavigate } from "react-router-dom";
import { SignOut, SquaresFour } from "@phosphor-icons/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AccountAvatar } from "@/components/common/layout/ProfileMenu";
import { useProfile, useSignOut, useUser } from "@/auth";

export function LandingAccount() {
  const navigate = useNavigate();
  const user = useUser();
  const { data: profile } = useProfile(user?.id);
  const { mutate: signOut } = useSignOut();
  if (!user) return null;

  const name = [profile?.full_name, user.email].find(Boolean) ?? "Your account";
  const initials = profile?.full_name
    ? profile.full_name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)
    : (user.email?.slice(0, 2).toUpperCase() ?? "U");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${name}`}
        className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ee6c4d] focus-visible:ring-offset-2 focus-visible:ring-offset-[#2A2828]"
      >
        <AccountAvatar initials={initials} size={40} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate font-medium">{name}</span>
          {profile?.full_name && <span className="block truncate text-xs text-[var(--content-muted-text)]">{user.email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* /sign-in sends them on to admin, onboarding or the dashboard. */}
        <DropdownMenuItem onSelect={() => navigate("/sign-in")}>
          <SquaresFour className="mr-2 h-4 w-4" aria-hidden />
          Go to App
        </DropdownMenuItem>
        {/* Signing out from the marketing site leaves them on it. */}
        <DropdownMenuItem onSelect={() => signOut()}>
          <SignOut className="mr-2 h-4 w-4" aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
