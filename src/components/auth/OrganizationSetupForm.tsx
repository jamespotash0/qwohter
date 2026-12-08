import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { InlineError } from '@/components/common/InlineError';
import { AuthButton, SupportLine } from './AuthShell';

interface OrganizationSetupFormProps {
  orgName: string;
  loading: boolean;
  onOrgNameChange: (name: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  error?: string | null;
}

export const OrganizationSetupForm = ({ orgName, loading, onOrgNameChange, onSubmit, error }: OrganizationSetupFormProps) => (
  <div className="space-y-6">
    <form onSubmit={onSubmit} className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="orgName">Organization name</Label>
        <Input id="orgName" value={orgName} onChange={e => onOrgNameChange(e.target.value)} placeholder="Acme Wall Systems" autoComplete="organization" required autoFocus />
        <p className="text-xs text-[var(--content-muted-text)]">You can change this later in Settings.</p>
      </div>
      <InlineError message={error} />
      <AuthButton type="submit" busy={loading} busyLabel="Creating…" disabled={!orgName.trim()}>Continue</AuthButton>
    </form>
    <SupportLine />
  </div>
);
