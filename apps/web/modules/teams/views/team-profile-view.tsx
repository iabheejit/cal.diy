"use client";

import SettingsHeader from "@calcom/features/settings/appDir/SettingsHeader";
import { hasAtLeastRole } from "@calcom/features/teams/lib/teamRoles";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { MembershipRole } from "@calcom/prisma/enums";
import type { RouterOutputs } from "@calcom/trpc/react";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { TextAreaField, TextField } from "@calcom/ui/components/form";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { showToast } from "@calcom/ui/components/toast";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useState } from "react";
import { DeleteTeamDialog } from "../components/DeleteTeamDialog";
import { TeamSettingsTabs } from "../components/TeamSettingsTabs";

type Team = RouterOutputs["viewer"]["teams"]["get"]["team"];

type Props = { teamId: number; initialRole: MembershipRole };

export default function TeamProfileView({ teamId, initialRole }: Props) {
  const { t } = useLocale();
  const { data, isPending, error } = trpc.viewer.teams.get.useQuery({ teamId });
  const role = data?.role ?? initialRole;

  return (
    <SettingsHeader title={data?.team.name ?? t("team_profile")} description={t("team_profile_description")}>
      <TeamSettingsTabs teamId={teamId} />
      <div className="mt-6">
        {isPending && <SkeletonText className="h-40 w-full" />}
        {error && <p className="text-error text-sm">{error.message}</p>}
        {data && (
          <>
            <TeamProfileForm
              key={data.team.id}
              team={data.team}
              canEdit={hasAtLeastRole(role, MembershipRole.ADMIN)}
            />
            {role === MembershipRole.OWNER && <DangerZone team={data.team} />}
          </>
        )}
      </div>
    </SettingsHeader>
  );
}

const emptyToNull = (value: string) => (value.trim() ? value.trim() : null);

export function TeamProfileForm({ team, canEdit }: { team: Team; canEdit: boolean }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const [name, setName] = useState(team.name);
  const [slug, setSlug] = useState(team.slug ?? "");
  const [bio, setBio] = useState(team.bio ?? "");
  const [logoUrl, setLogoUrl] = useState(team.logoUrl ?? "");
  const [brandColor, setBrandColor] = useState(team.brandColor ?? "");
  const [darkBrandColor, setDarkBrandColor] = useState(team.darkBrandColor ?? "");

  const update = trpc.viewer.teams.update.useMutation({
    onSuccess: async (savedTeam) => {
      // The server slugifies and de-duplicates the URL, so show what was stored, not what was typed.
      setSlug(savedTeam.slug ?? "");
      showToast(t("team_updated_successfully"), "success");
      await Promise.all([
        utils.viewer.teams.get.invalidate({ teamId: team.id }),
        utils.viewer.teams.list.invalidate(),
      ]);
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    update.mutate({
      teamId: team.id,
      name: name.trim(),
      slug: slug.trim() || undefined,
      bio: emptyToNull(bio),
      logoUrl: emptyToNull(logoUrl),
      brandColor: emptyToNull(brandColor),
      darkBrandColor: emptyToNull(darkBrandColor),
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-subtle p-6">
      {!canEdit && <p className="text-sm text-subtle">{t("team_profile_read_only")}</p>}
      <TextField
        label={t("team_name")}
        name="name"
        required
        maxLength={100}
        disabled={!canEdit}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label={t("team_url")}
        name="slug"
        maxLength={100}
        disabled={!canEdit}
        value={slug}
        onChange={(e) => setSlug(e.target.value)}
      />
      <TextAreaField
        label={t("team_bio")}
        name="bio"
        maxLength={1000}
        disabled={!canEdit}
        value={bio}
        onChange={(e) => setBio(e.target.value)}
      />
      <TextField
        label={t("team_logo_url")}
        name="logoUrl"
        type="url"
        placeholder="https://"
        disabled={!canEdit}
        value={logoUrl}
        onChange={(e) => setLogoUrl(e.target.value)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t("brand_color")}
          name="brandColor"
          placeholder="#292929"
          disabled={!canEdit}
          value={brandColor}
          onChange={(e) => setBrandColor(e.target.value)}
        />
        <TextField
          label={t("dark_brand_color")}
          name="darkBrandColor"
          placeholder="#fafafa"
          disabled={!canEdit}
          value={darkBrandColor}
          onChange={(e) => setDarkBrandColor(e.target.value)}
        />
      </div>
      {update.error && (
        <p className="text-error text-sm" role="alert">
          {update.error.message}
        </p>
      )}
      {canEdit && (
        <div className="flex justify-end">
          <Button type="submit" loading={update.isPending} disabled={!name.trim()}>
            {t("update")}
          </Button>
        </div>
      )}
    </form>
  );
}

function DangerZone({ team }: { team: Team }) {
  const { t } = useLocale();
  const router = useRouter();
  const utils = trpc.useUtils();
  const deleteTeam = trpc.viewer.teams.delete.useMutation({
    onSuccess: async () => {
      showToast(t("team_deleted_successfully"), "success");
      await utils.viewer.teams.list.invalidate();
      router.push("/teams");
    },
  });

  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-error p-6">
      <div>
        <h3 className="font-semibold text-emphasis">{t("danger_zone")}</h3>
        <p className="text-sm text-subtle">{t("delete_team_confirmation")}</p>
      </div>
      <DeleteTeamDialog
        teamName={team.name}
        isPending={deleteTeam.isPending}
        error={deleteTeam.error?.message}
        onConfirm={() => deleteTeam.mutate({ teamId: team.id })}
      />
    </div>
  );
}
