import { getServerErrorKey } from "./getServerErrorKey";

// Returns the i18n key to show for known update rejections, or null so callers keep their generic handling.
export const getUpdateErrorMessageKey = (message: string, code?: string): string | null => {
  const serverErrorKey = getServerErrorKey(message);
  if (serverErrorKey) return serverErrorKey;
  if (code === "FORBIDDEN") return "error_event_type_unauthorized_update";
  return null;
};
