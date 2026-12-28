import { IS_DUB_REFERRALS_ENABLED, WEBAPP_URL } from "@calcom/lib/constants";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import useMeQuery from "@calcom/trpc/react/hooks/useMeQuery";
import classNames from "@calcom/ui/classNames";
import { Avatar } from "@calcom/ui/components/avatar";
import { showToast } from "@calcom/ui/components/toast";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@coss/ui/components/menu";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleHelpIcon,
  CopyIcon,
  ExternalLinkIcon,
  GiftIcon,
  LogOutIcon,
  MoonIcon,
  SettingsIcon,
  UserIcon,
} from "@coss/ui/icons";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import posthog from "posthog-js";
import { useState } from "react";

export const HELP_URL = "https://github.com/iabheejit/cal.diy/blob/main/docs/user-guide.md";

interface UserDropdownProps {
  small?: boolean;
  side?: "top" | "bottom";
}

export function UserDropdown({ small, side = "bottom" }: UserDropdownProps) {
  const { t } = useLocale();
  const { data: user, isPending } = useMeQuery();
  const { data: session } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const publicUsername = session?.user?.orgAwareUsername ?? session?.user?.username;
  const publicPageUrl = publicUsername ? `${WEBAPP_URL}/${publicUsername}` : null;

  // Prevent rendering dropdown if user isn't available.
  // We don't want to show nameless user.
  if (!user && !isPending) {
    return null;
  }

  return (
    <Menu open={menuOpen} onOpenChange={setMenuOpen}>
      <MenuTrigger
        disabled={isPending}
        render={
          <button
            data-testid="user-dropdown-trigger-button"
            className={classNames(
              "hover:bg-emphasis todesktop:!bg-transparent group mx-0 flex w-full cursor-pointer appearance-none items-center rounded-full text-left outline-none transition focus:outline-none focus:ring-0 md:rounded-none lg:rounded",
              small ? "p-2" : "px-2 py-1.5"
            )}
          />
        }>
        <span
          className={classNames(
            small ? "h-4 w-4" : "h-5 w-5 ltr:mr-2 rtl:ml-2",
            "relative shrink-0 rounded-full"
          )}>
          <Avatar
            size={small ? "xs" : "xsm"}
            imageSrc={user?.avatarUrl ?? user?.avatar}
            alt={user?.username ? `${user.username} Avatar` : "Nameless User Avatar"}
            className="overflow-hidden"
          />
          <span
            className={classNames(
              "border-muted absolute -bottom-1 -right-1 rounded-full border bg-green-500",
              small ? "-bottom-0.5 -right-0.5 h-2.5 w-2.5" : "-bottom-0.5 right-0 h-2 w-2"
            )}
          />
        </span>
        {!small && (
          <span className="flex grow items-center gap-2">
            <span className="w-24 shrink-0 text-sm leading-none">
              <span className="text-emphasis block truncate py-0.5 font-medium leading-normal">
                {isPending ? "Loading..." : (user?.name ?? "Nameless User")}
              </span>
            </span>
            {menuOpen ? (
              <ChevronUpIcon
                className="group-hover:text-subtle text-muted h-4 w-4 shrink-0 transition rtl:mr-4"
                aria-hidden="true"
              />
            ) : (
              <ChevronDownIcon
                className="group-hover:text-subtle text-muted h-4 w-4 shrink-0 transition rtl:mr-4"
                aria-hidden="true"
              />
            )}
          </span>
        )}
      </MenuTrigger>

      <>
        <MenuPopup align="start" side={side}>
          <>
            <MenuItem render={<Link href="/settings/my-account/profile" />}>
              <UserIcon />
              {t("my_profile")}
            </MenuItem>
            <MenuItem render={<Link href="/settings/my-account/general" />}>
              <SettingsIcon />
              {t("my_settings")}
            </MenuItem>
            <MenuItem render={<Link href="/settings/my-account/out-of-office" />}>
              <MoonIcon />
              {t("out_of_office")}
            </MenuItem>
            <MenuSeparator />
          </>

          {publicPageUrl && (
            <>
              <MenuItem render={<a href={publicPageUrl} target="_blank" rel="noreferrer" />}>
                <ExternalLinkIcon />
                {t("view_public_page")}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  navigator.clipboard.writeText(publicPageUrl);
                  showToast(t("link_copied"), "success");
                }}>
                <CopyIcon />
                {t("copy_public_page_link")}
              </MenuItem>
              <MenuSeparator />
            </>
          )}
          {IS_DUB_REFERRALS_ENABLED && (
            <MenuItem
              render={<Link href="/refer" />}
              onClick={() => posthog.capture("refer_and_earn_clicked")}>
              <GiftIcon />
              {t("refer_and_earn")}
            </MenuItem>
          )}
          <MenuItem render={<a href={HELP_URL} target="_blank" rel="noreferrer" />}>
            <CircleHelpIcon />
            {t("help")}
          </MenuItem>
          <MenuSeparator />

          <MenuItem
            variant="destructive"
            onClick={() => {
              signOut({ callbackUrl: "/auth/logout" });
            }}>
            <LogOutIcon />
            {t("sign_out")}
          </MenuItem>
        </MenuPopup>
      </>
    </Menu>
  );
}
