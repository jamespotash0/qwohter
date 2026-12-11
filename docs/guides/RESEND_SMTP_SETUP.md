# Resend SMTP Setup for Supabase Auth Emails

This guide covers switching Supabase authentication emails from the default email service to Resend.com via SMTP.

## Why Use Resend?

- **Better deliverability** - Resend has better email reputation than Supabase's shared service
- **Custom domain** - Emails come from `@qwohter.com` instead of Supabase's domain
- **Consistent branding** - All emails (auth + transactional) come from the same service
- **Analytics** - Track email opens, clicks, and bounces in Resend dashboard

---

## Prerequisites

- Resend account with API key
- Domain `qwohter.com` verified in Resend
- Access to Supabase project dashboard

---

## Step 1: Get Resend SMTP Credentials

1. Log into [Resend Dashboard](https://resend.com/api-keys)
2. Create a new API key (or use existing one)
3. Note these SMTP credentials:

| Setting | Value |
|---------|-------|
| Host | `smtp.resend.com` |
| Port | `465` (SSL) or `587` (TLS) |
| Username | `resend` |
| Password | Your Resend API key |

---

## Step 2: Verify Domain in Resend

If `qwohter.com` is not already verified:

1. Go to [Resend Domains](https://resend.com/domains)
2. Click "Add Domain" and enter `qwohter.com`
3. Add the DNS records Resend provides:
   - **SPF record** - Authorizes Resend to send on your behalf
   - **DKIM records** - Cryptographic signature for emails
   - **DMARC record** (optional but recommended)
4. Wait for verification (usually 5-15 minutes)

---

## Step 3: Configure Supabase SMTP

1. Go to [Supabase Dashboard](https://supabase.com/dashboard)
2. Select your project
3. Navigate to: **Authentication** → **Email Templates** → **SMTP Settings**
   (Or: **Project Settings** → **Auth** → **SMTP**)
4. Enable **Custom SMTP**
5. Enter these settings:

| Field | Value |
|-------|-------|
| Sender email | `noreply@qwohter.com` |
| Sender name | `Qwohter` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Minimum interval | `60` (seconds between emails) |
| Username | `resend` |
| Password | `re_xxxxxxxxxxxx` (your API key) |

6. Click **Save**
7. Click **Send test email** to verify configuration

---

## Step 4: Customize Email Templates

In Supabase Dashboard → Authentication → Email Templates:

### Confirm Signup

**Subject:** `Your Qwohter code: {{ .Token }}`

**Body:** paste [`supabase/templates/confirmation.html`](../../supabase/templates/confirmation.html). Same look as the reset email.

### Reset Password

**Subject:** `Reset your Qwohter password`

**Body:** paste [`supabase/templates/recovery.html`](../../supabase/templates/recovery.html). Same look as the signup invite email: cream page, white card, coral button, a box for "didn't ask for this?". Its expiry line says 15 minutes (`otp_expiry = 900`); change it if the dashboard's Email OTP Expiration differs.

### Magic Link

**Subject:** `Your Qwohter sign-in link`

**Body:** paste [`supabase/templates/magic_link.html`](../../supabase/templates/magic_link.html). Same look as the reset email.

### Change Email Address

**Subject:** `Confirm your new Qwohter email`

**Body:** paste [`supabase/templates/email_change.html`](../../supabase/templates/email_change.html). Same look as the reset email.

### Invite User

**Subject:** `You're invited to Qwohter`

**Body:** paste [`supabase/templates/invite.html`](../../supabase/templates/invite.html). Only sent when someone uses Invite user on the dashboard's Users page; the app's team invites come from the `send-invite` function.

## Step 5: Test Email Flows

After configuration, test each email type:

| Flow | How to Test |
|------|-------------|
| Signup confirmation | Create a new test account |
| Password reset | Click "Forgot password" on login page |
| Magic link | Enable magic links and request one |
| Email change | Update email in account settings |

**Verify:**
- Emails arrive in inbox (not spam)
- Sender shows as `Qwohter <noreply@qwohter.com>`
- Links work correctly
- Styling renders properly

---

## Troubleshooting

### Emails going to spam
- Ensure domain is fully verified in Resend
- Add DMARC record: `v=DMARC1; p=none; rua=mailto:dmarc@qwohter.com`
- Wait 24-48 hours for DNS propagation

### Test email fails in Supabase
- Verify API key is correct
- Check port (try 587 if 465 doesn't work)
- Ensure sender email domain is verified in Resend

### Emails not sending
- Check Resend dashboard for errors
- Verify SMTP settings are saved in Supabase
- Check Supabase logs for SMTP errors

---

## Rollback

If issues occur:
1. Go to Supabase Dashboard → Authentication → SMTP Settings
2. Disable "Custom SMTP"
3. Supabase will revert to its default email service immediately

---

## Related Files

No code changes required. Existing auth code remains unchanged:
- `src/auth/services/authService.ts` - Auth operations
- `src/auth/hooks/useAuth.ts` - Auth hooks
- `src/pages/Auth.tsx` - Auth UI
- `src/pages/ForgotPassword.tsx` - Password reset UI

---

## Checklist

- [ ] Resend API key obtained
- [ ] Domain `qwohter.com` verified in Resend
- [ ] SMTP configured in Supabase dashboard
- [ ] Test email sent successfully
- [ ] Signup confirmation email works
- [ ] Password reset email works
- [ ] Magic link email works (if enabled)
- [ ] Email change confirmation works
- [ ] Emails arrive in inbox (not spam)
- [ ] Templates customized with Qwohter branding
