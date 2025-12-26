# Supabase Password Reset Configuration Guide

This guide will walk you through configuring password reset functionality for your Phea Nails website in Supabase.

## Overview

The password reset flow works like this:
1. User clicks "Forgot Password?" on the login page
2. User enters their email on `forgot-password.html`
3. Supabase sends a password reset email with a secure link
4. User clicks the link and is redirected to `reset-password.html`
5. User enters and confirms their new password
6. User is redirected back to login page

## Step-by-Step Configuration

### 1. Configure Email Templates in Supabase

1. **Log in to your Supabase Dashboard**
   - Go to https://supabase.com/dashboard
   - Select your project: `tqyjbltehuhftpxsgmxi`

2. **Navigate to Authentication Settings**
   - Click "Authentication" in the left sidebar
   - Click "Email Templates"

3. **Configure the Reset Password Email Template**
   - Find "Reset Password" in the template list
   - Click to edit
   - You'll see the default template with these variables:
     - `{{ .SiteURL }}` - Your site URL
     - `{{ .Token }}` - The secure reset token
     - `{{ .TokenHash }}` - Hashed token for URL

4. **Customize the Email Template (Optional)**
   
   Default template includes a reset link. You can customize the text, but keep the reset link intact:
   ```html
   <a href="{{ .SiteURL }}/reset-password.html?token_hash={{ .TokenHash }}&type=recovery">Reset Password</a>
   ```

   Or use the full URL format:
   ```html
   {{ .SiteURL }}/reset-password.html?token_hash={{ .TokenHash }}&type=recovery
   ```

### 2. Configure Site URL

1. **Go to Authentication > URL Configuration**
   - Still in Authentication settings
   - Look for "URL Configuration" section

2. **Set Site URL**
   - For local development: `http://localhost:8000`
   - For production: `https://yourdomain.com`
   
   This is the base URL that Supabase will use for all email links.

3. **Set Redirect URLs (Important!)**
   - Add the following URLs to the "Redirect URLs" allowlist:
     - Development: `http://localhost:8000/reset-password.html`
     - Production: `https://yourdomain.com/reset-password.html`
   
   This ensures Supabase will redirect to your reset password page after the user clicks the email link.

### 3. Email Provider Configuration

Supabase uses different email providers depending on your setup:

#### Option A: Use Supabase's Built-in Email (Default)
- No configuration needed for testing
- Limited to 3 emails per hour during development
- Good for testing, but not for production

#### Option B: Configure Custom SMTP (Recommended for Production)

1. **Navigate to Project Settings**
   - Click the gear icon (Settings) in the left sidebar
   - Select "Authentication"

2. **Scroll to "SMTP Settings"**
   - Enable "Enable Custom SMTP"
   
3. **Enter Your SMTP Details**
   Common providers:
   
   **SendGrid:**
   - Host: `smtp.sendgrid.net`
   - Port: `587`
   - Username: `apikey`
   - Password: Your SendGrid API key
   - Sender email: `noreply@yourdomain.com`
   - Sender name: `Phea Nails`

   **Gmail (for testing only):**
   - Host: `smtp.gmail.com`
   - Port: `587`
   - Username: Your Gmail address
   - Password: App-specific password (not your regular password)
   - Sender email: Your Gmail address
   - Sender name: `Phea Nails`

   **AWS SES:**
   - Host: `email-smtp.us-east-1.amazonaws.com` (adjust region)
   - Port: `587`
   - Username: Your SMTP username from AWS
   - Password: Your SMTP password from AWS
   - Sender email: Verified email in SES
   - Sender name: `Phea Nails`

4. **Test the Email**
   - Click "Send Test Email" to verify configuration
   - Check your inbox for the test email

### 4. Configure Password Requirements (Optional)

1. **Go to Authentication > Policies**
   - You can set password complexity requirements

2. **Minimum Password Length**
   - Default is 6 characters (as configured in the code)
   - You can increase this for better security

### 5. Test the Password Reset Flow

1. **Start your local server:**
   ```bash
   python3 -m http.server 8000
   ```

2. **Test the flow:**
   - Go to http://localhost:8000/index.html
   - Click "Login"
   - Click "Forgot Password?"
   - Enter an email address of a user in your database
   - Click "Send Reset Link"
   - Check the email inbox
   - Click the reset link in the email
   - You should be redirected to `reset-password.html`
   - Enter a new password
   - Submit and verify redirect to login page

3. **Verify in Supabase Dashboard:**
   - Go to Authentication > Users
   - The user's password should be updated
   - Try logging in with the new password

### 6. Production Deployment Checklist

When deploying to production:

- [ ] Update Site URL in Supabase to your production domain
- [ ] Add production redirect URL: `https://yourdomain.com/reset-password.html`
- [ ] Configure custom SMTP provider (don't use Supabase's built-in for production)
- [ ] Customize email templates with your branding
- [ ] Set appropriate password requirements
- [ ] Test the complete flow on production
- [ ] Update both forgot-password.html and reset-password.html with production Supabase keys if using different project
- [ ] Consider adding rate limiting for password reset requests

## Troubleshooting

### Email not received
1. Check spam/junk folder
2. Verify email provider configuration in Supabase
3. Check Supabase logs: Project Settings > API > Logs
4. Ensure user email exists in authentication table

### "Invalid or expired reset link" error
1. Links expire after 1 hour by default
2. Ensure Site URL is configured correctly
3. Check that redirect URLs are in the allowlist
4. Links can only be used once - request a new reset if needed

### Password reset succeeds but can't login
1. Clear browser cache and cookies
2. Check that new password meets requirements (min 6 characters)
3. Verify in Supabase Dashboard that user exists

### SMTP errors
1. Double-check SMTP credentials
2. Verify sender email is verified (if using SES or similar)
3. Check SMTP port (587 for TLS, 465 for SSL)
4. Ensure firewall isn't blocking SMTP ports

## Security Best Practices

1. **Use HTTPS in production** - Never use password reset over HTTP
2. **Rate limit password reset requests** - Prevent abuse
3. **Set strong password requirements** - Minimum 8-12 characters recommended
4. **Monitor reset attempts** - Check Supabase logs for suspicious activity
5. **Keep Supabase keys secure** - Never commit to public repositories
6. **Use environment variables** - For production deployments

## Code Files Reference

- **forgot-password.html** - Page where users request password reset
- **reset-password.html** - Page where users set new password
- **index.html** - Contains "Forgot Password?" link in sign-in form
- **styles.css** - Styling for forgot password link

## Support

If you encounter issues:
1. Check Supabase documentation: https://supabase.com/docs/guides/auth/passwords
2. Review Supabase logs in dashboard
3. Check browser console for JavaScript errors
4. Verify all URLs are configured correctly
