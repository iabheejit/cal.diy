export const RESERVED_TEAM_SLUGS: readonly string[] = [
  "team",
  "teams",
  "apps",
  "settings",
  "api",
  "auth",
  "event-types",
  "availability",
  "bookings",
  "booking",
  "workflows",
  "insights",
  "d",
  "org",
  "signup",
  "login",
  "logout",
  "embed",
  "video",
  "success",
  "reschedule",
  "cancel",
  "404",
  "500",
  "admin",
  "public",
  "static",
  "_next",
];

export function isReservedTeamSlug(slug: string): boolean {
  return RESERVED_TEAM_SLUGS.includes(slug.toLowerCase());
}

// These words were reserved after teams already existed. Adding them to RESERVED_TEAM_SLUGS would make
// TeamPublicService stop serving any team that already uses one, so they are refused on create and rename only.
export const WRITE_ONLY_RESERVED_TEAM_SLUGS: readonly string[] = [
  "forms",
  "routing",
  "docs",
  "pricing",
  "legal",
  "connections",
];

export function isReservedTeamSlugOnWrite(slug: string): boolean {
  const normalized = slug.toLowerCase();
  return isReservedTeamSlug(normalized) || WRITE_ONLY_RESERVED_TEAM_SLUGS.includes(normalized);
}
