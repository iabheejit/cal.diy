type BuildEventTypePublicUrlInput = {
  bookerUrl: string;
  team: { slug: string | null; parentId: number | null } | null;
  username: string | null | undefined;
  eventSlug: string;
};

// Root teams are served under /team/<slug>; sub-teams keep their bare slug because org routing owns that namespace.
export const buildEventTypePublicUrl = ({
  bookerUrl,
  team,
  username,
  eventSlug,
}: BuildEventTypePublicUrlInput): string => {
  const owner = team ? `${team.parentId ? "" : "team/"}${team.slug}` : username;
  return `${bookerUrl}/${owner}/${eventSlug}`;
};
