-- Compact per-country availability snapshot (subscription/free vs rent/buy provider ids), filled
-- from full TMDB details by API and worker. Enables "in my subscriptions" filters without extra
-- TMDB requests and lets the app recognise rent/buy-only stores from real data.
ALTER TABLE "Media" ADD COLUMN "watchProviders" JSONB,
  ADD COLUMN "watchProvidersAt" TIMESTAMPTZ(3);
