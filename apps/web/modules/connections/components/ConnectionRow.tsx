import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Badge } from "@calcom/ui/components/badge";
import classNames from "classnames";
import type { ReactNode } from "react";

export function ConnectionRow({
  name,
  logo,
  subtitle,
  status,
  badge,
  problem,
  actions,
  testId,
}: {
  name: string;
  logo?: string;
  subtitle?: string;
  status: "connected" | "attention" | "available";
  badge?: ReactNode;
  /** What is wrong, and what the person can do about it */
  problem?: string;
  actions?: ReactNode;
  testId?: string;
}) {
  const { t } = useLocale();
  return (
    <li
      className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4 first:pt-0 last:pb-0"
      data-testid={testId}>
      {logo && (
        <img
          src={logo}
          alt=""
          className={classNames("h-10 w-10 shrink-0", logo.includes("-dark") && "dark:invert")}
        />
      )}
      <div className="min-w-0 flex-1 basis-40">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-emphasis text-sm">{name}</span>
          {status === "connected" && <Badge variant="success">{t("connected")}</Badge>}
          {status === "attention" && <Badge variant="warning">{t("needs_attention")}</Badge>}
          {badge}
        </div>
        {subtitle && <p className="break-words text-sm text-subtle">{subtitle}</p>}
        {problem && <p className="mt-1 text-default text-sm">{problem}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}
