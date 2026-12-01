ALTER TABLE "User" ADD COLUMN "temporaryPasswordExpiresAt" TIMESTAMP(3), ADD COLUMN "temporaryPasswordFailures" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "profilePhoto" TEXT;
