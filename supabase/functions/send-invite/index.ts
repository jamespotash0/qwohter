// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
// @ts-ignore
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.3'
import { appOrigin } from '../_shared/urls.ts';
import { emailHtml as brandedEmail, p } from '../_shared/email/layout.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/**
 * Escape HTML special characters to prevent XSS/injection in email templates
 */
function escapeHtml(text: string | undefined | null): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

interface InviteData {
  email: string;
  organizationName: string;
  organizationId: string;
  inviteToken: string;
  inviterName: string;
  role: 'Admin' | 'Member';
  appUrl?: string; // Used only when it is a localhost origin (development)
}

// @ts-ignore
serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 200,
      headers: corsHeaders
    });
  }

  try {
    // Verify authentication
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header' }),
        {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    // Initialize Supabase client to verify user
    // @ts-ignore
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    // @ts-ignore
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Verify JWT token
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    // Get Resend API key from environment
    // @ts-ignore
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    // @ts-ignore
    const defaultAppUrl = Deno.env.get('APP_URL') || 'https://www.qwohter.com';


    // Parse request body
    const requestData: InviteData = await req.json();

    // Validate required fields
    if (!requestData.inviteToken || !requestData.organizationId) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    // Verify user has permission to invite (must be Admin or Owner)
    const { data: membership, error: membershipError } = await supabase
      .from('memberships')
      .select('role')
      .eq('user_id', user.id)
      .eq('organization_id', requestData.organizationId)
      .eq('status', 'Active')
      .single();

    if (membershipError || !membership || !['Owner', 'Admin'].includes(membership.role)) {
      return new Response(
        JSON.stringify({ error: 'Insufficient permissions to send invitations' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    // Everything in the email comes from the stored invite, never from the request.
    const { data: invite } = await supabase.from('invite_tokens').select('email, role, expires_at, is_used, revoked_at')
      .eq('token', requestData.inviteToken).eq('organization_id', requestData.organizationId).maybeSingle();
    if (!invite?.email || invite.is_used || invite.revoked_at || new Date(invite.expires_at) < new Date()) {
      return new Response(JSON.stringify({ error: 'Invitation not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const [{ data: org }, { data: inviter }] = await Promise.all([
      supabase.from('organizations').select('name').eq('id', requestData.organizationId).single(),
      supabase.from('profiles').select('full_name, email').eq('id', user.id).single(),
    ]);
    requestData.email = invite.email;
    requestData.role = invite.role;
    requestData.organizationName = org?.name ?? 'your team';
    requestData.inviterName = inviter?.full_name || inviter?.email || 'A teammate';

    const appUrl = appOrigin(requestData.appUrl, defaultAppUrl);
    const inviteUrl = `${appUrl}/create-account?invite=${encodeURIComponent(requestData.inviteToken)}`;

    const expires = new Date(invite.expires_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
    const emailHtml = brandedEmail({
      title: `Join ${requestData.organizationName} on Qwohter`,
      preheader: `${requestData.inviterName} invited you to join ${requestData.organizationName}.`,
      body: p(`${escapeHtml(requestData.inviterName)} invited you to join <strong>${escapeHtml(requestData.organizationName)}</strong> on Qwohter, where your team prices quotes, sends proposals and manages projects.`),
      button: { label: 'Accept invitation', url: inviteUrl },
      note: `This invitation is yours, works once, and expires ${expires}.`,
      footer: `Sent to ${escapeHtml(requestData.email)}. Didn&rsquo;t expect this? You can ignore it; nothing happens unless the link is used.`,
    });

    // Prepare plain text version for email clients that don't support HTML
    // Note: Plain text doesn't need HTML escaping, but we keep original values
    const emailText = `
${requestData.inviterName} invited you to join ${requestData.organizationName}

Accept your invitation: ${inviteUrl}

Sent to ${requestData.email}
    `;

    if (!resendApiKey) {
      console.error('RESEND_API_KEY not found in environment variables');
      return new Response(
        JSON.stringify({ error: 'Email service not configured' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    // Send email using Resend API
    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'Qwohter Team <invites@qwohter.com>',
        to: [requestData.email],
        subject: `Join ${escapeHtml(requestData.organizationName)} on Qwohter`,
        html: emailHtml,
        text: emailText,
      }),
    });

    const resendData = await resendResponse.json();

    if (!resendResponse.ok) {
      console.error('Resend API error:', resendData);
      return new Response(
        JSON.stringify({ error: 'Failed to send invitation email' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        }
      );
    }

    console.log('Invitation email sent successfully:', resendData);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Invitation sent successfully',
        emailId: resendData.id
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  } catch (error) {
    console.error('Error in send-invite function:', error);

    return new Response(
      JSON.stringify({
        error: 'Internal server error'
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
});
