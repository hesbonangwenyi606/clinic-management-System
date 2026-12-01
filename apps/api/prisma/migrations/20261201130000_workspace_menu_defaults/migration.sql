CREATE TABLE "WorkspaceMenuDefault" (
    "id" INTEGER NOT NULL CHECK ("id" = 1),
    "menuItems" TEXT[] NOT NULL,
    CONSTRAINT "WorkspaceMenuDefault_pkey" PRIMARY KEY ("id")
);
