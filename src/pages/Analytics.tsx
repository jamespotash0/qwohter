import { useMemo } from "react";
import { PageContent } from "@/components/common/layout";
import { OpenAsPanelButton } from "@/components/features/panels/OpenAsPanelButton";
import { FileText } from "lucide-react";
import { useProposals } from "@/hooks/queries/useProposals";
import { useBidsList } from "@/hooks/queries/useBids";
import { withAllQuoteDetails } from "@/utils/bidProposalRows";
import { useCurrentOrganization } from "@/hooks/queries/useOrganization";
import { useUser } from "@/auth";
import { filterMainVersionProposals } from "@/utils/analyticsCalculations";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { trackEvent } from "@/lib/analytics";
import { useSearchParams } from "react-router-dom";

// Tab components
import { AnalyticsOverviewTab } from "@/components/features/analytics/AnalyticsOverviewTab";
import { AnalyticsPipelineTab } from "@/components/features/analytics/AnalyticsPipelineTab";
import { AnalyticsProductsTab } from "@/components/features/analytics/AnalyticsProductsTab";
import { AnalyticsSourcesTab } from "@/components/features/analytics/AnalyticsSourcesTab";

// Page tokens, not shadcn's --muted/--card: index.css pins those to light values, so dark mode lost the selected tab.
const tabClass = 'text-[var(--content-muted-text)] data-[state=active]:bg-[var(--content-card-bg)] data-[state=active]:text-[var(--content-header-text)] data-[state=active]:shadow-sm';

// Analytics: Overview, Pipeline, Products and Sources tabs over the main version of each proposal.
const Analytics = () => {
  const user = useUser();
  const { organization: currentOrganization } = useCurrentOrganization(user?.id || '');
  const { data: proposals = [], isLoading: rowsLoading } = useProposals(currentOrganization?.id);
  // Quote-flow rows keep their money on the current version, not total_value.
  const { data: quoteDetails = [], isLoading: detailsLoading } = useBidsList(currentOrganization?.id);
  const proposalsLoading = rowsLoading || detailsLoading;
  const [searchParams] = useSearchParams();

  const mainVersionProposals = useMemo(() => {
    return filterMainVersionProposals(withAllQuoteDetails(proposals, quoteDetails));
  }, [proposals, quoteDetails]);

  return (
    <PageContent
      title="Analytics"
      showPageHeader={true}
      headerActions={<OpenAsPanelButton id="analytics" tooltip />}
    >
      {proposalsLoading ? (
        <div className="flex flex-col items-center justify-center py-20">
          <div className="w-12 h-12 border-4 border-coral border-t-transparent rounded-full animate-spin mb-4" />
          <p className="text-sm text-[var(--content-muted-text)]">Loading analytics…</p>
        </div>
      ) : proposals.length === 0 ? (
        <div className="text-center py-12">
          <FileText className="mx-auto mb-4 h-8 w-8 text-[var(--content-muted-text)]" aria-hidden />
          <p className="mb-1 font-medium text-[var(--content-header-text)]">No proposals yet</p>
          <p className="text-sm text-[var(--content-muted-text)]">Analytics fill in as you create and send proposals.</p>
        </div>
      ) : (
        <Tabs defaultValue={searchParams.get("tab") ?? "overview"} className="w-full [container-type:inline-size]" onValueChange={(tab) => trackEvent('analytics_tab_viewed', { tab })}>
          <TabsList className="mb-4 bg-[var(--accent-cream)]">
            <TabsTrigger value="overview" className={tabClass}>Overview</TabsTrigger>
            <TabsTrigger value="pipeline" className={tabClass}>Pipeline</TabsTrigger>
            <TabsTrigger value="products" className={tabClass}>Products</TabsTrigger>
            <TabsTrigger value="sources" className={tabClass}>Sources</TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            <AnalyticsOverviewTab proposals={mainVersionProposals} />
          </TabsContent>

          <TabsContent value="pipeline">
            <AnalyticsPipelineTab proposals={mainVersionProposals} />
          </TabsContent>

          <TabsContent value="products">
            <AnalyticsProductsTab proposals={mainVersionProposals} />
          </TabsContent>

          <TabsContent value="sources">
            <AnalyticsSourcesTab proposals={mainVersionProposals} />
          </TabsContent>
        </Tabs>
      )}
    </PageContent>
  );
};

export default Analytics;
