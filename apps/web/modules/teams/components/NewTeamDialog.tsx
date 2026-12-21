"use client";

import { Dialog } from "@calcom/features/components/controlled-dialog";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import slugify from "@calcom/lib/slugify";
import { trpc } from "@calcom/trpc/react";
import { Button } from "@calcom/ui/components/button";
import { DialogClose, DialogContent, DialogFooter } from "@calcom/ui/components/dialog";
import { TextAreaField, TextField } from "@calcom/ui/components/form";
import { revalidateEventTypesList } from "@calcom/web/app/(use-page-wrapper)/(main-nav)/event-types/actions";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useState } from "react";

export function NewTeamButton() {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        StartIcon="plus"
        size="sm"
        variant="fab"
        data-testid="new-team-button"
        onClick={() => setOpen(true)}>
        {t("new_team")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent type="creation" title={t("create_team")}>
          <NewTeamForm onCancel={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function NewTeamForm({ onCancel }: { onCancel: () => void }) {
  const { t } = useLocale();
  const router = useRouter();
  const utils = trpc.useUtils();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [bio, setBio] = useState("");

  const createTeam = trpc.viewer.teams.create.useMutation({
    onSuccess: async (team) => {
      await utils.viewer.teams.list.invalidate();
      await revalidateEventTypesList().catch(() => undefined);
      router.push(`/settings/teams/${team.id}/profile`);
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    createTeam.mutate({
      name: name.trim(),
      slug: slug.trim() || undefined,
      bio: bio.trim() || undefined,
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <TextField
        label={t("team_name")}
        name="name"
        required
        maxLength={100}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <TextField
        label={t("team_url")}
        name="slug"
        maxLength={100}
        placeholder={slugify(name) || t("team_slug_placeholder")}
        hint={t("team_slug_hint")}
        value={slug}
        onChange={(event) => setSlug(slugify(event.target.value, true))}
      />
      <TextAreaField
        label={t("team_bio")}
        name="bio"
        maxLength={1000}
        value={bio}
        onChange={(event) => setBio(event.target.value)}
      />
      {createTeam.error && (
        <p className="text-error text-sm" role="alert">
          {t(createTeam.error.message)}
        </p>
      )}
      <DialogFooter>
        <DialogClose onClick={onCancel} />
        <Button type="submit" loading={createTeam.isPending} disabled={!name.trim()}>
          {t("create_team")}
        </Button>
      </DialogFooter>
    </form>
  );
}
