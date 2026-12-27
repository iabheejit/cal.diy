-- The "custom brand colours" off switch stored the old defaults literally, which now pins rows to the old palette
UPDATE "users" SET "brandColor" = NULL WHERE lower("brandColor") = '#292929';
UPDATE "users" SET "darkBrandColor" = NULL WHERE lower("darkBrandColor") = '#fafafa';

UPDATE "Team" SET "brandColor" = NULL WHERE lower("brandColor") = '#292929';
UPDATE "Team" SET "darkBrandColor" = NULL WHERE lower("darkBrandColor") = '#fafafa';
