-- Moderation measures against accounts: MUTE (no publishing) and SUSPEND (no sign-in).
CREATE TABLE "UserSanction" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "note" VARCHAR(1000) NOT NULL DEFAULT '',
    "ticketId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMPTZ(3),
    "liftedAt" TIMESTAMPTZ(3),
    "liftedById" UUID,

    CONSTRAINT "UserSanction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "UserSanction_kind_check" CHECK ("kind" IN ('MUTE', 'SUSPEND'))
);

CREATE INDEX "UserSanction_userId_kind_liftedAt_idx" ON "UserSanction"("userId", "kind", "liftedAt");
CREATE INDEX "UserSanction_createdAt_idx" ON "UserSanction"("createdAt");

ALTER TABLE "UserSanction" ADD CONSTRAINT "UserSanction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserSanction" ADD CONSTRAINT "UserSanction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "UserSanction" ADD CONSTRAINT "UserSanction_liftedById_fkey" FOREIGN KEY ("liftedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Records stay as moderation history: the app may create and lift, but not delete them.
REVOKE DELETE ON "UserSanction" FROM taleshelf_app;
