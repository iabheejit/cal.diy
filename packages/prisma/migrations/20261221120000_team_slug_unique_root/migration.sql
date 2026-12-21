-- The existing @@unique([slug, parentId]) treats NULL parentId values as distinct,
-- so it never stopped two root teams sharing a slug.
CREATE UNIQUE INDEX "Team_slug_root_key" ON "Team"("slug") WHERE "parentId" IS NULL;
