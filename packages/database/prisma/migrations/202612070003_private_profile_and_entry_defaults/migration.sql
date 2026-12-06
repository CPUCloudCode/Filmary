-- Change defaults only. Existing profiles, section settings and entries keep their visibility.
ALTER TABLE "User"
  ALTER COLUMN "visibility" SET DEFAULT 'PRIVATE',
  ALTER COLUMN "privacy" SET DEFAULT
    '{"library":"PRIVATE","stats":"PRIVATE","activity":"PRIVATE","favorites":"PRIVATE","lists":"PRIVATE","social":"PRIVATE"}'::jsonb;

ALTER TABLE "UserMediaEntry" ALTER COLUMN "visibility" SET DEFAULT 'PRIVATE';
