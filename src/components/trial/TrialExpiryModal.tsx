import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, TrendingUp, CheckCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface TrialExpiryModalProps {
  /** Days remaining in trial */
  daysRemaining: number;
  /** Whether to show the modal */
  open: boolean;
  /** Callback when modal is closed */
  onClose: () => void;
  /** Optional: metrics to show user value */
  metrics?: {
    proposalsCreated?: number;
    totalRevenue?: number;
    teamMembers?: number;
  };
}

/**
 * Modal shown at 3-day warning before trial expiration
 * Shows value metrics and encourages payment method addition
 */
export const TrialExpiryModal: React.FC<TrialExpiryModalProps> = ({
  daysRemaining,
  open,
  onClose,
  metrics,
}) => {
  const navigate = useNavigate();
  const [shouldShow, setShouldShow] = useState(false);

  useEffect(() => {
    // Check if we should show this modal
    // Only show once when hitting 3-day threshold
    const lastShown = localStorage.getItem('trial_expiry_modal_shown');
    const now = Date.now();

    if (daysRemaining === 3 && open) {
      // Show once per day at 3-day mark
      if (!lastShown || (now - parseInt(lastShown)) > 24 * 60 * 60 * 1000) {
        setShouldShow(true);
        localStorage.setItem('trial_expiry_modal_shown', now.toString());
      }
    }
  }, [daysRemaining, open]);

  const handleAddPayment = () => {
    navigate('/settings?tab=billing');
    onClose();
  };

  const handleRemindLater = () => {
    // Set reminder for tomorrow
    const tomorrow = Date.now() + (24 * 60 * 60 * 1000);
    localStorage.setItem('trial_expiry_modal_remind_at', tomorrow.toString());
    onClose();
  };

  if (!shouldShow || !open) return null;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-orange-100 dark:bg-orange-900/30">
            <Clock className="h-5 w-5 text-orange-600" />
          </div>

          <DialogTitle>
            Your trial ends in {daysRemaining} days
          </DialogTitle>

          <DialogDescription>
            You've made great progress! Add a payment method now to ensure uninterrupted access to all features.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 mt-6">
          {/* Value Metrics */}
          {metrics && (
            <div className="bg-[var(--accent-cream)] rounded-[var(--radius-menu)] p-6 border border-[var(--line)]">
              <h3 className="text-sm font-semibold text-[var(--content-muted-text)] mb-4 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[var(--brand-coral-ink)]" />
                Your progress so far
              </h3>
              <div className="grid grid-cols-3 gap-4">
                {metrics.proposalsCreated !== undefined && (
                  <div className="text-center">
                    <div className="text-2xl font-semibold text-[var(--content-header-text)]">
                      {metrics.proposalsCreated}
                    </div>
                    <div className="text-xs text-[var(--content-muted-text)] mt-1">
                      Proposals created
                    </div>
                  </div>
                )}
                {metrics.totalRevenue !== undefined && (
                  <div className="text-center">
                    <div className="text-2xl font-semibold text-[var(--content-header-text)]">
                      ${metrics.totalRevenue.toLocaleString()}
                    </div>
                    <div className="text-xs text-[var(--content-muted-text)] mt-1">
                      Total value
                    </div>
                  </div>
                )}
                {metrics.teamMembers !== undefined && (
                  <div className="text-center">
                    <div className="text-2xl font-semibold text-[var(--content-header-text)]">
                      {metrics.teamMembers}
                    </div>
                    <div className="text-xs text-[var(--content-muted-text)] mt-1">
                      Team members
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Benefits Reminder */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--content-muted-text)]">
              What you keep with a subscription
            </h3>
            <div className="space-y-2">
              {[
                'Unlimited proposals',
                'Full team collaboration features',
                'Advanced analytics and reporting',
                'Priority customer support',
                'All your data and history',
              ].map((benefit, index) => (
                <div key={index} className="flex items-center gap-3">
                  <CheckCircle className="w-5 h-5 text-green-500 flex-shrink-0" />
                  <span className="text-sm text-[var(--content-muted-text)]">{benefit}</span>
                </div>
              ))}
            </div>
          </div>

          {/* No Charge Notice */}
          <div className="bg-green-50 border border-green-200 rounded-[var(--radius-menu)] p-4">
            <p className="text-sm text-green-800 font-medium text-center">
              💳 No charge until your trial ends on Day 14
            </p>
            <p className="text-xs text-green-700 text-center mt-1">
              Cancel anytime, no questions asked
            </p>
          </div>

          {/* Action Buttons */}
          <DialogFooter>
            <Button onClick={handleRemindLater} variant="outline">
              Remind me tomorrow
            </Button>
            <Button onClick={handleAddPayment}>
              Add payment method
            </Button>
          </DialogFooter>

          {/* Footer Note */}
          <p className="text-xs text-center text-[var(--content-muted-text)]">
            Questions? Contact our support team anytime
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
};
