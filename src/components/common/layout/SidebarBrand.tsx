/** Logo at the top of the rail; hovering it swaps in the sidebar mode toggle. */

import { useState } from "react";
import { QwohterLogo } from "@/components/common/QwohterLogo";
import { SidebarModeToggle } from "./SidebarModeToggle";

export function SidebarBrand() {
  const [hovered, setHovered] = useState(false);
  return (
    // 40px slot at 12px inset puts its centre on the rail's 32px axis, over the nav icons.
    <div className="flex h-14 items-center pl-3">
      <div
        className="relative h-10 w-10 flex-shrink-0"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-[120ms] ${hovered ? "opacity-0" : "opacity-100"}`}>
          {/* The mark's ink sits 4% left of its viewBox centre; nudge it onto the icon axis. */}
          <QwohterLogo size="sm" className="translate-x-[4%]" />
        </div>
        <div className={`absolute inset-0 flex items-center justify-center transition-opacity duration-[120ms] ${hovered ? "opacity-100" : "opacity-0 pointer-events-none"}`}>
          <SidebarModeToggle />
        </div>
      </div>
    </div>
  );
}
