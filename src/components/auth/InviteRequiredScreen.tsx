/** /create-account without an invitation: accounts start with a demo. */

import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { AuthShell, authLink } from './AuthShell';

export const InviteRequiredScreen = () => (
  <AuthShell title="You need an invitation" subtitle="Accounts start with a demo. We'll show you Qwohter, then send your invitation.">
    <div className="space-y-3">
      <Button asChild className="ask-press w-full"><Link to="/demo">Request a Demo</Link></Button>
      <Button asChild variant="outline" className="ask-press w-full"><Link to="/contact-us">Contact Us</Link></Button>
    </div>
    <p className="mt-8 text-sm text-[var(--content-muted-text)]">Already have an account? <Link to="/sign-in" className={authLink}>Sign in</Link></p>
  </AuthShell>
);
