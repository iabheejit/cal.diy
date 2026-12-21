import { useCreateEventTypeForm } from "@calcom/atoms/hooks/event-types/private/useCreateEventTypeForm";
import { createEventTypeInput } from "@calcom/features/eventtypes/lib/types";
import { useDebounce } from "@calcom/lib/hooks/useDebounce";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { HttpError } from "@calcom/lib/http-error";
import type { EventType } from "@calcom/prisma/client";
import { trpc } from "@calcom/trpc/react";
import { getServerErrorKey } from "@calcom/web/modules/event-types/lib/getServerErrorKey";
import { useState } from "react";
import type { z } from "zod";

const SLUG_CONFLICT_MESSAGE = /slug.*already exists/i;

export const useCreateEventType = (
  onSuccessMutation: (eventType: EventType) => void,
  onErrorMutation: (message: string) => void
) => {
  const utils = trpc.useUtils();
  const { t } = useLocale();
  const { form, isManagedEventType } = useCreateEventTypeForm();
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm, 500);

  const createMutation = trpc.viewer.eventTypesHeavy.create.useMutation({
    onSuccess: async ({ eventType }) => {
      onSuccessMutation(eventType);

      await utils.viewer.eventTypes.getEventTypesFromGroup.fetchInfinite({
        group: { teamId: eventType.teamId, parentId: eventType.parentId },
        searchQuery: debouncedSearchTerm,
        limit: 10,
      });

      form.reset();
    },
    onError: (err) => {
      let error = err.message;
      if (err instanceof HttpError) {
        error = `${err.statusCode}: ${err.message}`;
      }

      if (err.data?.code === "BAD_REQUEST") {
        const trimmedMessage = err.message?.trim();
        const serverErrorKey = trimmedMessage ? getServerErrorKey(trimmedMessage) : null;
        if (!trimmedMessage || trimmedMessage === err.data.code) {
          error = `${err.data.code}: ${t("unexpected_error_try_again")}`;
        } else if (serverErrorKey) {
          error = `${err.data.code}: ${t(serverErrorKey)}`;
        } else if (SLUG_CONFLICT_MESSAGE.test(err.message)) {
          error = `${err.data.code}: ${t("error_event_type_url_duplicate")}`;
        }
      }

      if (err.data?.code === "UNAUTHORIZED" || err.data?.code === "FORBIDDEN") {
        error = `${err.data.code}: ${t("error_event_type_unauthorized_create")}`;
      }
      onErrorMutation(error);
    },
  });

  return { form, createMutation, isManagedEventType };
};
