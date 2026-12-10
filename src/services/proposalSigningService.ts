/**
 * Proposal Signing Service
 *
 * Handles e-signature operations for proposals:
 * - Sending proposals for signature
 * - Getting signing data for public signing page
 * - Submitting signatures
 */

import { supabase } from '@/integrations/supabase/client';
import { functionError } from '@/lib/functionError';
import { MAYBE_SIGNED } from '@shared/signing/settle.ts';

// ============================================================================
// Types
// ============================================================================

export interface SigningPageData {
  proposal: {
    id: string;
    proposal_number: string;
    project_name: string;
  };
  organization: {
    id: string;
    name: string;
    logo_url?: string;
  };
  signingToken: {
    id: string;
    client_name: string | null;
    client_email: string;
    client_company: string | null;
    status: string;
    expires_at: string | null;
  };
  pdfUrl: string;
}

export interface SubmitSignatureParams {
  accessToken: string;
  signerName: string;
  signerEmail: string;
  signerCompany?: string;
  signatureType: 'draw' | 'type';
  signatureData: string; // Base64 PNG for draw, styled text for type
  signatureFont?: string;
  timeZone?: string;
}

export interface SubmitSignatureResult {
  success: boolean;
  signedPdfUrl?: string;
  error?: string;
  /** Nothing was saved and trying again can work. */
  retry?: boolean;
}

// ============================================================================
// Signing page (public, via token)
// ============================================================================

/** The server's own words; without an answer from it the library's message means nothing to a customer. */
const customerReason = async (error: { message: string; context?: unknown }) =>
  error.context instanceof Response ? functionError(error) : "We couldn't reach the server. Check your connection and try again.";

/**
 * Get data for the public signing page
 * This is called without authentication, using only the access token.
 * A link that can't be used comes back as the server's reason, written for the customer.
 */
export async function getSigningData(accessToken: string): Promise<SigningPageData | { error: string }> {
  try {
    const { data, error } = await supabase.functions.invoke('get-signing-data', {
      body: { accessToken },
    });

    if (error) return { error: await customerReason(error) };

    return data as SigningPageData;
  } catch (error) {
    console.error('[getSigningData] Unexpected error:', error);
    return { error: 'Failed to load proposal' };
  }
}

/**
 * Track when the signing page is viewed
 */
export async function trackSigningView(accessToken: string): Promise<void> {
  try {
    await supabase.functions.invoke('track-signing-view', {
      body: { accessToken },
    });
  } catch (error) {
    // Don't throw - view tracking is not critical
    console.error('[trackSigningView] Error:', error);
  }
}

// ============================================================================
// Submit Signature (Public - via token)
// ============================================================================

/**
 * Submit a signature on the public signing page
 * This embeds the signature in the PDF and updates the signing token status
 */
export async function submitSignature(
  params: SubmitSignatureParams
): Promise<SubmitSignatureResult> {
  try {
    // Map frontend params to edge function expected format
    // Edge function expects 'token', frontend uses 'accessToken'
    const { accessToken, ...rest } = params;
    const { data, error } = await supabase.functions.invoke('submit-signature', {
      body: { token: accessToken, ...rest },
    });

    if (error) {
      const answer = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
      // Only our function answers with `error`. After anything else, a gateway's error included, it may have been saved.
      return typeof answer?.error === 'string'
        ? { success: false, error: answer.error, retry: answer.retry === true }
        : { success: false, error: MAYBE_SIGNED };
    }

    return {
      success: true,
      signedPdfUrl: data.signedPdfUrl,
    };
  } catch (error) {
    console.error('[submitSignature] Unexpected error:', error);
    return {
      success: false,
      error: MAYBE_SIGNED,
    };
  }
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Get the signing URL for a token
 */
export function getSigningUrl(accessToken: string): string {
  const baseUrl = window.location.origin;
  return `${baseUrl}/sign/${accessToken}`;
}
