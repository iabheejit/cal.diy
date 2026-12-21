const SERVER_REJECTION_KEYS = [
  "team_event_type_requires_rr_or_collective",
  "host_not_team_member",
  "event_type_owner_cannot_change",
] as const;

const isServerRejectionKey = (message: string): message is (typeof SERVER_REJECTION_KEYS)[number] =>
  SERVER_REJECTION_KEYS.some((key) => key === message);

// Returns the i18n key to show for known update rejections, or null so callers keep their generic handling.
export const getUpdateErrorMessageKey = (message: string, code?: string): string | null => {
  if (isServerRejectionKey(message)) return message;
  if (code === "FORBIDDEN") return "error_event_type_unauthorized_update";
  return null;
};
