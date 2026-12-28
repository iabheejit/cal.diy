"use client";

import SettingsHeader from "@calcom/features/settings/appDir/SettingsHeader";
import { hasAtLeastRole } from "@calcom/features/teams/lib/teamRoles";
import { DEFAULT_DARK_BRAND_COLOR, DEFAULT_LIGHT_BRAND_COLOR } from "@calcom/lib/constants";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import slugify from "@calcom/lib/slugify";
import { MembershipRole } from "@calcom/prisma/enums";
import type { RouterInputs, RouterOutputs } from "@calcom/trpc/react";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { TextAreaField, TextField } from "@calcom/ui/components/form";
import { ImageUploader } from "@calcom/ui/components/image-uploader";
import { SkeletonText } from "@calcom/ui/components/skeleton";
import { showToast } from "@calcom/ui/components/toast";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useState } from "react";
import { DeleteTeamDialog } from "../components/DeleteTeamDialog";
import { TeamSettingsTabs } from "../components/TeamSettingsTabs";

// Mirrors the server allowlist in packages/features/teams/lib/teamLogo.ts; SVG is refused there because it can carry script.
const TEAM_LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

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

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function getZodFieldErrors(data: unknown): Record<string, string[] | undefined> {
  if (typeof data !== "object" || data === null || !("zodError" in data)) return {};
  const { zodError } = data;
  if (typeof zodError !== "object" || zodError === null || !("fieldErrors" in zodError)) return {};
  const { fieldErrors } = zodError;
  if (typeof fieldErrors !== "object" || fieldErrors === null) return {};
  return fieldErrors as Record<string, string[] | undefined>;
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="text-error mt-1 text-sm" role="alert">
      {message}
    </p>
  );
}

const RENDERED_FIELDS = ["name", "slug", "bio", "brandColor", "darkBrandColor"] as const;

export function TeamProfileForm({ team, canEdit }: { team: Team; canEdit: boolean }) {
  const { t } = useLocale();
  const utils = trpc.useUtils();
  const [name, setName] = useState(team.name);
  const [slug, setSlug] = useState(team.slug ?? "");
  const [bio, setBio] = useState(team.bio ?? "");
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

  const refreshTeam = async () => {
    await Promise.all([
      utils.viewer.teams.get.invalidate({ teamId: team.id }),
      utils.viewer.teams.list.invalidate(),
    ]);
  };

  // The logo is saved on its own, like an avatar, so it never rides along with (or is blocked by) the text fields.
  const uploadLogo = trpc.viewer.teams.uploadLogo.useMutation({
    onSuccess: async () => {
      showToast(t("team_logo_updated"), "success");
      await refreshTeam();
    },
    onError: (error) => showToast(t(error.message), "error"),
  });
  const removeLogo = trpc.viewer.teams.removeLogo.useMutation({
    onSuccess: async () => {
      showToast(t("team_logo_removed"), "success");
      await refreshTeam();
    },
    onError: (error) => showToast(t(error.message), "error"),
  });

  // Unchanged legacy values are not re-validated, since they are not sent and must not block an unrelated edit.
  const isChanged = (value: string, stored: string | null) => emptyToNull(value) !== (stored ?? null);
  const clientErrors = {
    brandColor:
      isChanged(brandColor, team.brandColor) && brandColor.trim() && !HEX_COLOR.test(brandColor.trim())
        ? t("invalid_hex_color")
        : undefined,
    darkBrandColor:
      isChanged(darkBrandColor, team.darkBrandColor) &&
      darkBrandColor.trim() &&
      !HEX_COLOR.test(darkBrandColor.trim())
        ? t("invalid_hex_color")
        : undefined,
  };
  const hasClientErrors = Object.values(clientErrors).some(Boolean);
  // Only clearing a stored slug is blocked; a team with no slug yet can still save other edits.
  const slugIsEmpty = !slug.trim() && (team.slug ?? "") !== "";

  // The server strips Zod messages to "Invalid input" and keeps the detail in zodError.
  const fieldErrors = getZodFieldErrors(update.error?.data);
  const serverError = (field: string) => fieldErrors[field]?.[0];
  // Errors on fields this form does not render would otherwise vanish, so they keep the generic message visible.
  const hasRenderedFieldErrors = RENDERED_FIELDS.some((field) => fieldErrors[field]?.length);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (hasClientErrors || slugIsEmpty || !name.trim()) return;

    // Only changed fields are sent so a legacy stored value that no longer validates cannot block an unrelated edit.
    const payload: RouterInputs["viewer"]["teams"]["update"] = { teamId: team.id };
    if (name.trim() !== team.name) payload.name = name.trim();
    if (slug.trim() !== (team.slug ?? "")) payload.slug = slug.trim();
    if (emptyToNull(bio) !== (team.bio ?? null)) payload.bio = emptyToNull(bio);
    if (emptyToNull(brandColor) !== (team.brandColor ?? null)) payload.brandColor = emptyToNull(brandColor);
    if (emptyToNull(darkBrandColor) !== (team.darkBrandColor ?? null)) {
      payload.darkBrandColor = emptyToNull(darkBrandColor);
    }
    update.mutate(payload);
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-subtle p-6">
      {!canEdit && <p className="text-sm text-subtle">{t("team_profile_read_only")}</p>}
      <div data-testid="field-name">
        <TextField
          label={t("team_name")}
          name="name"
          required
          maxLength={100}
          disabled={!canEdit}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <FieldError message={serverError("name")} />
      </div>
      <div data-testid="field-slug">
        <TextField
          label={t("team_url")}
          name="slug"
          maxLength={100}
          disabled={!canEdit}
          value={slug}
          onChange={(e) => setSlug(slugify(e.target.value, true))}
        />
        <FieldError message={slugIsEmpty && canEdit ? t("team_url_required") : serverError("slug")} />
      </div>
      <div data-testid="field-bio">
        <TextAreaField
          label={t("team_bio")}
          name="bio"
          maxLength={1000}
          disabled={!canEdit}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
        />
        <FieldError message={serverError("bio")} />
      </div>
      <div data-testid="field-logo">
        <h2 className="mb-2 font-medium text-sm">{t("team_logo")}</h2>
        <div className="flex items-center gap-4">
          {team.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={team.logoUrl}
              alt={t("team_logo_alt", { name: team.name })}
              className="h-16 w-16 rounded-md"
            />
          ) : null}
          {canEdit && (
            <div className="flex gap-2">
              <ImageUploader
                target="logo"
                id="team-logo-upload"
                testId="team-logo"
                buttonMsg={t("upload_logo")}
                imageSrc={team.logoUrl ?? undefined}
                uploadInstruction={t("team_logo_upload_instruction")}
                allowedMimeTypes={TEAM_LOGO_MIME_TYPES}
                rejectedTypeMessage={t("team_logo_invalid_type")}
                handleAvatarChange={(logo) => uploadLogo.mutate({ teamId: team.id, logo })}
              />
              {team.logoUrl && (
                <Button
                  type="button"
                  color="secondary"
                  loading={removeLogo.isPending}
                  onClick={() => removeLogo.mutate({ teamId: team.id })}>
                  {t("remove_logo")}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div data-testid="field-brandColor">
          <TextField
            label={t("brand_color")}
            name="brandColor"
            placeholder={DEFAULT_LIGHT_BRAND_COLOR}
            disabled={!canEdit}
            value={brandColor}
            onChange={(e) => setBrandColor(e.target.value)}
          />
          <FieldError message={clientErrors.brandColor ?? serverError("brandColor")} />
        </div>
        <div data-testid="field-darkBrandColor">
          <TextField
            label={t("dark_brand_color")}
            name="darkBrandColor"
            placeholder={DEFAULT_DARK_BRAND_COLOR}
            disabled={!canEdit}
            value={darkBrandColor}
            onChange={(e) => setDarkBrandColor(e.target.value)}
          />
          <FieldError message={clientErrors.darkBrandColor ?? serverError("darkBrandColor")} />
        </div>
      </div>
      {update.error && !hasRenderedFieldErrors && (
        <p className="text-error text-sm" role="alert">
          {t(update.error.message)}
        </p>
      )}
      {canEdit && (
        <div className="flex justify-end">
          <Button
            type="submit"
            loading={update.isPending}
            disabled={!name.trim() || slugIsEmpty || hasClientErrors}>
            {t("update")}
          </Button>
        </div>
      )}
    </form>
  );
}

export function DangerZone({ team }: { team: Team }) {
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
