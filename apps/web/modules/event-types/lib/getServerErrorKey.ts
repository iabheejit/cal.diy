const SERVER_ERROR_KEYS = [
  "team_event_type_requires_rr_or_collective",
  "host_not_team_member",
  "event_type_owner_cannot_change",
  "event_type_requires_google_calendar_error",
] as const;

export type ServerErrorKey = (typeof SERVER_ERROR_KEYS)[number];

// The server rejects with an i18n key as the message; matching exactly keeps unrelated errors untranslated.
export const getServerErrorKey = (message: string): ServerErrorKey | null =>
  SERVER_ERROR_KEYS.find((key) => key === message) ?? null;
