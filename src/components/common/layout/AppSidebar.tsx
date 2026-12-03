import {
  House,
  FileText,
  ChartBar,
  Kanban,
  AddressBook,
  Buildings,
  CheckSquare,
  SquaresFour,
  CalendarBlankIcon,
  Sun,
  Wrench,
  Calculator,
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
import { useMemo, useCallback } from "react";
import { trackEvent } from "@/lib/analytics";

interface MenuItem {
  title: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  icon: React.ComponentType<any>;
  path: string;
  roles: string[];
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
 * Two of those eleven are gone rather than moved. Orders and Acknowledgments
 * were stages of a job, not places — an order belongs to the job that sold it,
 * and an unanswered acknowledgment belongs in the cross-job queue with every
 * other thing waiting on a person. Both are still reachable: /orders/:id
 * resolves to its job, and /acknowledgments lands on Today.
 *
 * What is left divides cleanly. Today and Dashboard are where you start;
 * Pipeline is the money moving through; Work is time and people; Reference is
 * what you look things up in.
 */
const menuGroups: MenuGroup[] = [
  {
    label: null,
    items: [
      // Everything across every job that needs a person, worst first.
      { title: "Today", icon: Sun, path: "/today", roles: ALL_ROLES },
      { title: "Dashboard", icon: House, path: "/dashboard", roles: ALL_ROLES },
    ],
  },
  {
    label: "Pipeline",
    items: [
      { title: "Bids", icon: Calculator, path: "/bids", roles: ALL_ROLES },
      { title: "Proposals", icon: FileText, path: "/proposals", roles: ALL_ROLES },
      // A won quote becomes a job: orders, freight, crews and billing hang off it.
      { title: "Jobs", icon: Kanban, path: "/project-board", roles: ALL_ROLES },
    ],
  },
  {
    label: "Work",
    items: [
      { title: "Tasks", icon: CheckSquare, path: "/task-board", roles: ALL_ROLES },
      // A week of site work by crew. Double-booking is refused by the database.
      { title: "Schedule", icon: Wrench, path: "/schedule", roles: ALL_ROLES },
      { title: "Calendar", icon: CalendarBlankIcon, path: "/calendar", roles: ALL_ROLES },
    ],
  },
  {
    label: "Reference",
    items: [
      { title: "Contacts", icon: AddressBook, path: "/contacts", roles: ALL_ROLES },
      { title: "Companies", icon: Buildings, path: "/companies", roles: ALL_ROLES },
      { title: "Forms", icon: SquaresFour, path: "/forms", roles: ALL_ROLES },
      { title: "Analytics", icon: ChartBar, path: "/analytics", roles: ALL_ROLES },
    ],
  },
];

/**
 * Shared easing/duration for everything that moves when the sidebar opens.
 * Keeping the panel width, the labels and the header on one curve is what
 * makes the slide read as a single motion rather than several.
 */
const SLIDE = "transition-[opacity,transform] duration-[180ms] ease-[cubic-bezier(0.32,0.72,0,1)]";

export function AppSidebar() {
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
  const isCollapsed = state === "collapsed";
  const location = useLocation();
  const navigate = useNavigate();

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
      onMouseLeave={() => setIsHovered(false)}
    >
      <SidebarContent className="px-0 pt-0 pb-6 flex-1">
        {visibleGroups.map((group, groupIndex) => (
        <SidebarGroup
          key={group.label ?? "start"}
          className={`px-2 py-0 ${groupIndex > 0 ? "mt-2" : ""}`}
        >
          {/*
            The heading slot keeps its height in both states so the rail's
            vertical rhythm does not change when the panel opens. Open, it is a
            label; collapsed, it is the rule that label was implying anyway.
          */}
          {group.label && (
            <div className="relative h-6" aria-hidden={isCollapsed}>
              <span
                className={`absolute bottom-1 left-[15px] font-inter text-[10px] font-medium uppercase tracking-wider whitespace-nowrap text-[var(--sidebar-nav-text)] ${SLIDE} ${
                  isCollapsed ? "opacity-0 -translate-x-1" : "opacity-50 translate-x-0"
                }`}
              >
                {group.label}
              </span>
              <span
                className={`absolute bottom-[9px] left-[15px] h-px w-[18px] rounded-full bg-[var(--sidebar-nav-text)] ${SLIDE} ${
                  isCollapsed ? "opacity-25" : "opacity-0"
                }`}
              />
            </div>
          )}
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {group.items.map((item) => {
                const isActive = location.pathname === item.path;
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
                      className={`group/item h-11 w-full justify-start gap-3.5 overflow-hidden pl-[15px] pr-[15px] [&>svg]:!size-[18px] group-data-[collapsible=icon]:!size-auto group-data-[collapsible=icon]:!h-11 group-data-[collapsible=icon]:!w-full group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:!pl-[15px] transition-colors duration-[120ms] ${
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
                        className={`font-inter text-sm tracking-tight whitespace-nowrap ${SLIDE} ${
                          isActive ? 'font-medium' : 'font-normal'
                        } ${isCollapsed ? 'opacity-0 -translate-x-1' : 'opacity-100 translate-x-0'}`}
                      >
                        {item.title}
                      </span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        ))}
      </SidebarContent>
    </Sidebar>
  );
}
