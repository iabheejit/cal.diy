type SelectableCalendar = {
  externalId: string;
  integration: string;
  credentialId: number;
  delegationCredentialId: string | null;
  eventTypeId?: number | null;
};

/** Adds a calendar to, or removes it from, the ones checked for conflicts */
export async function setCalendarSelected(
  { externalId, integration, credentialId, delegationCredentialId, eventTypeId }: SelectableCalendar,
  isSelected: boolean
): Promise<void> {
  const body = {
    integration,
    externalId,
    ...(delegationCredentialId && { delegationCredentialId }),
    // new URLSearchParams does not accept numbers
    credentialId: String(credentialId),
    ...(eventTypeId ? { eventTypeId: String(eventTypeId) } : {}),
  };
  const headers = { "Content-Type": "application/json" };
  const response = isSelected
    ? await fetch("/api/availability/calendar", { method: "POST", headers, body: JSON.stringify(body) })
    : await fetch(`/api/availability/calendar?${new URLSearchParams(body)}`, { method: "DELETE", headers });

  if (!response.ok) {
    throw new Error(`Unable to ${isSelected ? "add" : "remove"} a ${integration} calendar`);
  }
}
