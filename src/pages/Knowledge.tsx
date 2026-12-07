/** Knowledge: what the AI knows about how this dealer works. Proposal Style is the first section. */

import { useUser } from '@/auth';
import { PageContent } from '@/components/common/layout';
import { ProposalStyle } from '@/components/features/knowledge/ProposalStyle';
import { useCurrentOrganization } from '@/hooks/queries/useOrganization';
import { hasAdminPermissions } from '@/utils/permissions';

export default function Knowledge() {
  const user = useUser();
  const { organization, role } = useCurrentOrganization(user?.id || '');
  return (
    // Fit the viewport so the chat scrolls, not the page.
    <PageContent title="Knowledge" showPageHeader className="!h-[calc(100dvh-var(--shell-top)-3rem)]">
      <ProposalStyle organizationId={organization?.id} canEdit={hasAdminPermissions(role ?? 'Member')} />
    </PageContent>
  );
}
