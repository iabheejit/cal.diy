import { APP_NAME, LOGO_VERSION } from "@calcom/lib/constants";
import classNames from "@calcom/ui/classNames";

const DEFAULT_SRC = "/api/logo";

export function Logo({
  small,
  icon,
  inline = true,
  className,
  src = DEFAULT_SRC,
}: {
  small?: boolean;
  icon?: boolean;
  inline?: boolean;
  className?: string;
  src?: string;
}) {
  // Only our own endpoint is known to serve a dark variant and to be the mark that "Cal" completes.
  const isDefaultSrc = src === DEFAULT_SRC;
  const variant = icon ? "icon" : "logo";
  const versionedSrc = (type: string) => `${DEFAULT_SRC}?type=${type}&v=${LOGO_VERSION}`;
  let lightSrc = icon ? `${src}?type=icon` : src;
  if (isDefaultSrc) lightSrc = versionedSrc(variant);
  const darkSrc = isDefaultSrc ? versionedSrc(`${variant}-dark`) : undefined;
  const sizeClassName = icon ? "mx-auto w-9" : classNames(small ? "h-7" : "h-8", "w-auto");

  return (
    // min-h-max: some callers pass a height smaller than the artwork, which would make it overflow
    <h3
      className={classNames("logo min-h-max", inline && "inline-flex items-center align-middle", className)}>
      <strong className={classNames(!icon && "inline-flex items-center gap-2")}>
        <img
          className={classNames(sizeClassName, darkSrc && "dark:hidden")}
          alt={APP_NAME}
          title={APP_NAME}
          src={lightSrc}
        />
        {/* display:none also hides from screen readers, so only the visible image's alt is announced */}
        {darkSrc && (
          <img
            className={classNames(sizeClassName, "hidden dark:block")}
            alt={APP_NAME}
            title={APP_NAME}
            src={darkSrc}
          />
        )}
        {isDefaultSrc && !icon && (
          <span
            aria-hidden="true"
            className={classNames("font-sans font-semibold text-emphasis", small ? "text-lg" : "text-xl")}>
            Cal
          </span>
        )}
      </strong>
    </h3>
  );
}
