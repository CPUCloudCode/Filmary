-- Profiles may use an own colour (#rrggbb) besides the eight palette names, like communities.
-- Existing values stay valid; only the check is widened.
ALTER TABLE "User" DROP CONSTRAINT "user_accent_values";
ALTER TABLE "User" ADD CONSTRAINT "user_accent_values" CHECK (
  "accent" IN ('violet', 'blue', 'cyan', 'green', 'amber', 'orange', 'red', 'pink')
  OR "accent" ~ '^#[0-9a-f]{6}$'
);
