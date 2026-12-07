import {
  House,
  FileText,
  ChartBar,
  Kanban,
  AddressBook,
  BookOpen,
  CheckSquare,
  CalendarBlankIcon,
} from "@phosphor-icons/react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useCurrentOrganization } from "@/hooks/queries/useOrganization";
import { useUser } from "@/auth";
import { useMemo, useCallback, useRef, useEffect } from "react";
import { trackEvent } from "@/lib/analytics";
import { SidebarBrand } from "./SidebarBrand";
import { SidebarAccount } from "./SidebarAccount";
import { SLIDE, LAST_APP_PATH } from "./sidebarMotion";
import { OpenAsPanelButton } from "@/components/features/panels/OpenAsPanelButton";
import type { PanelId } from "@/stores/ui/panelsStore";

interface MenuItem {
  title: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  icon: React.ComponentType<any>;
  path: string;
  roles: string[];
  /** Pages that can also open as a side panel. */
  panel?: PanelId;
}

interface MenuGroup {
  /** Null for the top group, which needs no heading to be understood. */
  label: string | null;
  items: MenuItem[];
}

const ALL_ROLES = ['Owner', 'Admin', 'Member'];

/**
 * Grouped, because eleven flat items was a list you read rather than a place
 * you navigate.
 *
 * What is left divides cleanly. Dashboard is where you start;
 * Pipeline is the money moving through; Work is time and people; Reference is
 * what you look things up in.
 */
const menuGroups: MenuGroup[] = [
  {
    label: null,
    items: [
      { title: "Dashboard", icon: House, path: "/dashboard", roles: ALL_ROLES },
    ],
  },
  {
    label: "Pipeline",
    items: [
      { title: "Proposals", icon: FileText, path: "/proposals", roles: ALL_ROLES, panel: "proposals" },
      // A won proposal becomes a job: freight, crews and billing hang off it.
      { title: "Projects", icon: Kanban, path: "/project-board", roles: ALL_ROLES },
    ],
  },
  {
    label: "Work",
    items: [
      { title: "Tasks", icon: CheckSquare, path: "/task-board", roles: ALL_ROLES },
      { title: "Calendar", icon: CalendarBlankIcon, path: "/calendar", roles: ALL_ROLES },
    ],
  },
  {
    label: "Reference",
    items: [
      { title: "Contacts", icon: AddressBook, path: "/contacts", roles: ALL_ROLES },
      { title: "Knowledge", icon: BookOpen, path: "/knowledge", roles: ALL_ROLES },
      // Forms hidden: AI is replacing the wizard. /forms still works; proposal creation links there.
      { title: "Analytics", icon: ChartBar, path: "/analytics", roles: ALL_ROLES, panel: "analytics" },
    ],
  },
];

export function AppSidebar({ onLogout }: { onLogout: () => void }) {
  const user = useUser();
  const { role: currentUserRole } = useCurrentOrganization(user?.id || '');

  // A group whose every item is filtered away by role would otherwise leave a
  // heading with nothing under it.
  const visibleGroups = useMemo(
    () =>
      menuGroups
        .map(group => ({
          ...group,
          items: group.items.filter(item =>
            currentUserRole ? item.roles.includes(currentUserRole) : true
          ),
        }))
        .filter(group => group.items.length > 0),
    [currentUserRole]
  );

  const { state, setIsHovered } = useSidebar();
  // A dock menu renders outside the sidebar; moving into it must not collapse the panel under it.
  const dockMenuOpen = useRef(false);
  const onDockMenu = useCallback((open: boolean) => {
    dockMenuOpen.current = open;
    if (!open) setIsHovered(false);
  }, [setIsHovered]);
  const isCollapsed = state === "collapsed";
  const location = useLocation();
  const navigate = useNavigate();

  // Settings' Back button returns here.
  useEffect(() => {
    // /notifications only redirects (it opens the panel), so it's never a place to come back to.
    if (location.pathname.startsWith('/notifications')) return;
    try { sessionStorage.setItem(LAST_APP_PATH, location.pathname + location.search); } catch { /* private mode */ }
  }, [location.pathname, location.search]);

  const handleNavigate = useCallback((path: string, title: string, event?: React.MouseEvent) => {
    event?.preventDefault();
    event?.stopPropagation();
    trackEvent('navigation_clicked', { item: title.toLowerCase().replace(/\s+/g, '_') });
    navigate(path);
  }, [navigate]);

  return (
    <Sidebar
      className="bg-sidebar-bg"
      collapsible="icon"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => { if (!dockMenuOpen.current) setIsHovered(false); }}
    >
      <SidebarBrand />
      <SidebarContent className="px-0 pt-2 pb-6 flex-1">
        {visibleGroups.map((group) => (
        <SidebarGroup
          key={group.label ?? "start"}
          className="px-2 py-0"
        >
          {/*
            The heading slot keeps its height in both states so the rail's
            vertical rhythm does not change when the panel opens. Open, it is a
            label; collapsed, it is the rule that label was implying anyway.
          */}
          {group.label && (
            <div className="relative h-8" aria-hidden={isCollapsed}>
              <span
                className={`absolute bottom-2 left-4 text-xs font-semibold uppercase tracking-wider whitespace-nowrap text-[var(--sidebar-nav-text)] ${SLIDE} ${
                  isCollapsed ? "opacity-0 -translate-x-1" : "opacity-100 translate-x-0"
                }`}
              >
                {group.label}
              </span>
              <span
                className={`absolute bottom-4 left-4 h-px w-4 rounded-full bg-[var(--sidebar-nav-text)] ${SLIDE} ${
                  isCollapsed ? "opacity-25" : "opacity-0"
                }`}
              />
            </div>
          )}
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {group.items.map((item) => {
                const isActive = location.pathname === item.path || (item.path === '/proposals' && location.pathname.startsWith('/bids/'));
                const Icon = item.icon;

                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      /*
                        Three things in the shared cva have to be overridden:
                        !size-8 and !p-2 when collapsed, which snap the row to a
                        different shape mid-slide, and [&>svg]:size-4, which
                        pins every icon to 16px no matter what `size` the Icon
                        is given.

                        [&>svg]:!size-[18px] is the icon size dial. The left
                        inset must stay in step with it, since centring in the
                        collapsed rail is:
                          pl = (rail - 2*groupPadding - icon) / 2
                             = (64 - 16 - 18) / 2 = 15px
                        which also puts the icon centre on 32px — the centre of
                        the rail and of the logo slot above it.
                      */
                      className={`group/item h-10 w-full justify-start gap-3 overflow-hidden pl-[15px] pr-4 [&>svg]:!size-[18px] group-data-[collapsible=icon]:!size-auto group-data-[collapsible=icon]:!h-10 group-data-[collapsible=icon]:!w-full group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:!pl-[15px] transition-colors duration-[120ms] ${
                        isActive
                          ? 'text-[var(--sidebar-nav-text-active)] [&:hover]:text-[var(--sidebar-nav-text-active)]'
                          : 'text-[var(--sidebar-nav-text)] hover:text-[var(--sidebar-nav-text-hover)] hover:bg-[var(--sidebar-nav-bg-hover)]'
                      }`}
                      style={{
                        borderRadius: 'var(--sidebar-nav-border-radius)',
                        ...(isActive
                          ? {
                              backgroundColor: 'var(--sidebar-nav-bg-active)',
                              color: 'var(--sidebar-nav-text-active)',
                            }
                          : {})
                      }}
                      onClick={(e) => handleNavigate(item.path, item.title, e)}
                    >
                      {/* Icon sits at a fixed x in both states, so it never moves */}
                      <Icon
                        size={18}
                        weight={isActive ? 'fill' : 'regular'}
                        className={`flex-shrink-0 transition-colors duration-[120ms] ${
                          isActive
                            ? 'text-[var(--sidebar-icon-active)]'
                            : 'text-[var(--sidebar-icon-default)] group-hover/item:text-[var(--sidebar-icon-hover)]'
                        }`}
                        style={isActive ? { color: 'var(--sidebar-icon-active)' } : {}}
                      />
                      {/* Label stays mounted and fades, so it reveals with the panel */}
                      <span
                        className={`text-sm tracking-tight whitespace-nowrap ${SLIDE} ${
                          isActive ? 'font-medium' : 'font-normal'
                        } ${isCollapsed ? 'opacity-0 -translate-x-1' : 'opacity-100 translate-x-0'}`}
                      >
                        {item.title}
                      </span>
                    </SidebarMenuButton>
                    {/* A sibling, not a child: a button can't sit inside the row's button. */}
                    {item.panel && !isCollapsed && (
                      <OpenAsPanelButton
                        id={item.panel}
                        className="absolute right-1 top-1 opacity-0 focus-visible:opacity-100 group-hover/menu-item:opacity-100"
                      />
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarAccount onLogout={onLogout} onMenuOpenChange={onDockMenu} />
    </Sidebar>
  );
}
