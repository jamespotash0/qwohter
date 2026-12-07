/** Knowledge → Proposal Style. */

import { Link } from 'react-router-dom';
import { ProposalStyle } from '@/components/features/knowledge/ProposalStyle';
import { useKnowledgeAccess } from '@/hooks/queries/useKnowledge';

export default function KnowledgeStyle() {
  const { orgId, canEdit } = useKnowledgeAccess();
  return (
    // Fit the frame so the chat scrolls, not the page.
    <div className="flex h-full flex-col px-4 pb-6 pt-4 md:px-8">
      <Link to="/knowledge" className="mb-4 self-start text-sm text-[var(--content-muted-text)] hover:text-[var(--content-header-text)]">Knowledge</Link>
      <ProposalStyle organizationId={orgId} canEdit={!!canEdit} />
    </div>
  );
}
