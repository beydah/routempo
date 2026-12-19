# Running Routempo

Use Node 24 and Python 3. Run `npm ci`, `npm test`, `npm run build`, then `npm start`. Open http://127.0.0.1:3190/ and test a guest trip using public landmarks. Serve only `dist`. Verify HTTPS and real searches on each host since public providers may restrict origins.

## Optional account infrastructure

These are provisioning instructions for a future integration. The guest build has no required keys. Creating a project alone does not enable authentication.

1. Confirm available free capacity and approval. Create a dedicated Supabase project. Keep its password and privileged keys in a server secret store. Plan a public `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` only for a reviewed client integration.
2. Enable email verification and configure password recovery. Set the Authentication site URL to https://routempo.beydahsaglam.com/ and allowlist only exact callback URLs that your app implements. Do not allow wildcard production redirects.
3. In Google Cloud configure the OAuth consent screen and a Web client. Register the production origin and copy the exact Supabase callback from its Google provider settings, normally `https://<project-ref>.supabase.co/auth/v1/callback`. Put the client ID and secret in Supabase's Google provider settings only. OAuth does not activate Google Routes.
4. Implement PKCE callbacks, validate return destinations, restore guest input after login and implement session cleanup and deletion. Enable RLS before exposing tables. Restrict read, write and check policies to authenticated rows where `auth.uid() = owner_id`. Keep quota tables private. Do not sync locations without consent.
5. Test with two isolated accounts and a guest, including failed login, verification, recovery, logout, account deletion, cross-owner denial and blocked redirects. Keep account UI disabled until verified.

[Google provider](https://supabase.com/docs/guides/auth/social-login/auth-google) · [Redirect allowlist](https://supabase.com/docs/guides/auth/redirect-urls) · [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
