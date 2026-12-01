CREATE TABLE "RoleMenuDefault" (
    "role" "UserRole" NOT NULL,
    "menuItems" TEXT[] NOT NULL,
    CONSTRAINT "RoleMenuDefault_pkey" PRIMARY KEY ("role")
);
