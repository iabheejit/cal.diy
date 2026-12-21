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
  return RESERVED_TEAM_SLUGS.indexOf(slug.toLowerCase()) !== -1;
}
