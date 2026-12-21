"use client";

import { useLocale } from "@calcom/lib/hooks/useLocale";
import useTheme from "@calcom/lib/hooks/useTheme";
import { Avatar } from "@calcom/ui/components/avatar";
import { Icon } from "@calcom/ui/components/icon";
import EmptyPage from "@calcom/web/modules/event-types/components/EmptyPage";
import type { getServerSideProps } from "@server/lib/team/[slug]/getServerSideProps";
import type { InferGetServerSidePropsType } from "next";
import Link from "next/link";

export type PageProps = InferGetServerSidePropsType<typeof getServerSideProps>;

export function TeamPage({ team, safeBio }: PageProps) {
  const { t } = useLocale();
  useTheme(team.theme);

  const isBioEmpty = !safeBio.replace("<p><br></p>", "").length;
  const isEventListEmpty = team.eventTypes.length === 0;

  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <div className="border-subtle bg-default text-default mb-8 overflow-hidden rounded-xl border p-4">
        {team.logoUrl && (
          // biome-ignore lint/performance/noImgElement: logos are same-origin uploads served from /api/avatar
          <img
            src={team.logoUrl}
            alt={t("team_logo_alt", { name: team.name })}
            className="h-16 w-16 rounded-full object-cover"
          />
        )}
        <h1 className="font-cal text-emphasis mb-1 mt-4 text-xl" data-testid="team-name-title">
          {team.name}
        </h1>
        {!isBioEmpty && (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Content is sanitized via markdownToSafeHTML on the server
          <div
            className="text-default wrap-break-word text-sm [&_a]:text-blue-500 [&_a]:underline [&_a]:hover:text-blue-600"
            data-testid="team-bio"
            dangerouslySetInnerHTML={{ __html: safeBio }}
          />
        )}
      </div>

      <div
        className={isEventListEmpty ? "rounded-md" : "border-subtle rounded-md border"}
        data-testid="event-types">
        {team.eventTypes.map((type) => (
          <Link
            key={type.id}
            prefetch={false}
            href={`/team/${team.slug}/${type.slug}`}
            className="bg-default border-subtle dark:bg-cal-muted dark:hover:bg-subtle hover:bg-cal-muted group relative flex border-b transition first:rounded-t-md last:rounded-b-md last:border-b-0"
            data-testid="event-type-link">
            <Icon
              name="arrow-right"
              className="text-emphasis absolute right-4 top-4 h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100"
            />
            <div className="block w-full p-5">
              <h2 className="text-default pr-2 text-sm font-semibold">{type.title}</h2>
              <p className="text-subtle mt-1 text-xs">
                {type.length} {t("minutes")}
                {type.schedulingType &&
                  ` · ${type.schedulingType === "ROUND_ROBIN" ? t("round_robin") : t("collective")}`}
              </p>
            </div>
          </Link>
        ))}
      </div>

      {isEventListEmpty && <EmptyPage name={team.name} />}

      {team.membersVisible && team.members.length > 0 && (
        <section className="mt-8" data-testid="team-members">
          <h2 className="text-emphasis mb-3 text-sm font-semibold">{t("team_members")}</h2>
          <ul className="flex flex-wrap gap-4">
            {team.members.map((member) => (
              <li key={member.username ?? member.name} className="flex items-center gap-2 text-sm">
                <Avatar size="sm" alt={member.name ?? member.username ?? ""} imageSrc={member.avatarUrl} />
                <span className="text-default">{member.name ?? member.username}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

export default TeamPage;
