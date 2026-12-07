/** Knowledge → Proposal Style. */

import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PageContent } from '@/components/common/layout';
import { ProposalStyle } from '@/components/features/knowledge/ProposalStyle';
import { useKnowledgeAccess } from '@/hooks/queries/useKnowledge';

export default function KnowledgeStyle() {
  const { orgId, canEdit } = useKnowledgeAccess();
  return (
    // Fit the viewport so the chat scrolls, not the page.
    <PageContent className="!h-[calc(100dvh-var(--shell-top)-3rem)]">
      <Link to="/knowledge" className="mb-4 inline-flex items-center gap-2 text-sm text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]"><ArrowLeft className="h-4 w-4" />Knowledge</Link>
      <ProposalStyle organizationId={orgId} canEdit={!!canEdit} />
    </PageContent>
  );
}
