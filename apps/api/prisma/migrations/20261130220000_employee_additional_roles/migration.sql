ALTER TABLE "User" ADD COLUMN "additionalRoles" "UserRole"[] NOT NULL DEFAULT ARRAY[]::"UserRole"[];
