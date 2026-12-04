<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.
https://ai.studio/apps/ba948d0e-fb5a-42ea-8a36-c602a7e33333

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set `GROK_API_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` in `.env.local`.
   AI keys are server-side only; Groq and Gemini keys are optional fallbacks. Never expose a
   Supabase service-role key to the browser or commit `.env.local`.
3. If the existing database schema is already installed, apply
   `supabase/migrations/020_gla_clubs.sql` and `supabase/migrations/021_admin_management.sql`
   in the Supabase SQL Editor. These add the GLA clubs and the protected admin operations for
   creating colleges and clubs, managing college member roles, and removing members.
4. Enable Supabase email/password sign-up. To send new users directly to onboarding after sign-up,
   disable email confirmation in the Supabase Auth settings. If it stays enabled, Supabase won't
   return a session at sign-up and the app can't sign the user in automatically.
5. Run the app:
   `npm run dev`