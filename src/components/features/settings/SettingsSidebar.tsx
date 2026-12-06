import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "@phosphor-icons/react";
import { useSettingsGroups } from "./settingsTabs";
import { trackEvent } from "@/lib/analytics";
import { LAST_APP_PATH } from "@/components/common/layout/sidebarMotion";

/** Settings takes over the sidebar: a way back to where you were, then the sections. */
export function SettingsSidebar() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const groups = useSettingsGroups();
  const activeTab = searchParams.get("tab") || "profile";

  const goBack = () => {
    let to = "/dashboard";
    try { to = sessionStorage.getItem(LAST_APP_PATH) || to; } catch { /* private mode */ }
    navigate(to);
  };

  const handleTabChange = (tabId: string) => {
    trackEvent("settings_tab_viewed", { tab: tabId });
    setSearchParams({ tab: tabId });
  };

  return (
    <aside className="flex w-[--sidebar-width] flex-shrink-0 flex-col h-full overflow-y-auto bg-[var(--sidebar-bg)] pb-6">
      <div className="px-2 pt-2">
        <button
          type="button"
          onClick={goBack}
          className="flex h-10 w-full items-center gap-2 rounded-[var(--sidebar-nav-border-radius)] pl-3 text-sm text-[var(--sidebar-nav-text)] transition-colors duration-[120ms] hover:bg-[var(--sidebar-nav-bg-hover)] hover:text-[var(--sidebar-nav-text-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40"
        >
          <ArrowLeft size={16} />
          Back
        </button>
        <h1 className="px-3 pb-2 pt-4 text-lg font-semibold tracking-tight text-[var(--content-header-text)]">Settings</h1>
      </div>

      <nav className="space-y-5 px-2 pt-2" aria-label="Settings sections">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--sidebar-nav-text)]">
              {group.label}
            </div>
            <div className="space-y-px">
              {group.tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleTabChange(tab.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex h-9 w-full items-center rounded-[var(--sidebar-nav-border-radius)] px-3 text-left text-sm tracking-tight transition-colors duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-coral)]/40 ${
                      isActive
                        ? "bg-[var(--sidebar-nav-bg-active)] font-medium text-[var(--sidebar-nav-text-active)]"
                        : "text-[var(--sidebar-nav-text)] hover:bg-[var(--sidebar-nav-bg-hover)] hover:text-[var(--sidebar-nav-text-hover)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
}
