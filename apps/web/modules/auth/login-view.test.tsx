import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ErrorCode } from "@calcom/features/auth/lib/ErrorCode";
import { APP_NAME } from "@calcom/lib/constants";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Login from "./login-view";

const signInMock = vi.hoisted(() => vi.fn());

vi.mock("next-auth/react", () => ({ signIn: signInMock }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/auth/login",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@calcom/lib/hooks/useCompatSearchParams", () => ({
  useCompatSearchParams: () => new URLSearchParams(),
}));
vi.mock("@calcom/lib/hooks/useLocale", () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));
vi.mock("@components/AddToHomescreen", () => ({ default: () => null }));
vi.mock("@components/auth/TwoFactor", () => ({ default: () => <div data-testid="two-factor" /> }));
vi.mock("@components/auth/BackupCode", () => ({ default: () => <div data-testid="backup-code" /> }));

// The coss inputs expect React 19 ref-as-prop, so under React 18 react-hook-form's ref never attaches.
vi.mock("@coss/ui/components/input", async () => {
  const { forwardRef } = await import("react");
  return { Input: forwardRef<HTMLInputElement>((props, ref) => <input ref={ref} {...props} />) };
});
vi.mock("@coss/ui/components/input-group", async () => {
  const { forwardRef } = await import("react");
  return {
    InputGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    InputGroupAddon: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    InputGroupInput: forwardRef<HTMLInputElement>((props, ref) => <input ref={ref} {...props} />),
  };
});

const renderLogin = () =>
  render(
    <Login
      {...({
        csrfToken: "csrf",
        isGoogleLoginEnabled: false,
        isOutlookLoginEnabled: false,
        totpEmail: null,
      } as unknown as React.ComponentProps<typeof Login>)}
    />
  );

const fillCredentials = async () => {
  const user = userEvent.setup();
  await user.type(
    document.querySelector<HTMLInputElement>('input[name="email"]') as HTMLInputElement,
    "person@example.com"
  );
  await user.type(
    document.querySelector<HTMLInputElement>('input[name="password"]') as HTMLInputElement,
    "secret"
  );
};

describe("login page when sign-in is rate limited", () => {
  beforeEach(() => {
    signInMock.mockReset();
    signInMock.mockResolvedValue({ error: ErrorCode.RateLimitExceeded });
  });

  it("explains that there were too many attempts after the password step", async () => {
    renderLogin();
    await fillCredentials();

    fireEvent.submit(screen.getByTestId("login-form"));

    expect(await screen.findByText("too_many_login_attempts")).toBeInTheDocument();
    expect(screen.queryByText("something_went_wrong")).not.toBeInTheDocument();
  });

  it("shows the same message where the two-factor code is entered", async () => {
    signInMock
      .mockResolvedValueOnce({ error: ErrorCode.SecondFactorRequired })
      .mockResolvedValueOnce({ error: ErrorCode.RateLimitExceeded });
    renderLogin();
    await fillCredentials();

    fireEvent.submit(screen.getByTestId("login-form"));
    expect(await screen.findByTestId("two-factor")).toBeInTheDocument();

    fireEvent.submit(screen.getByTestId("login-form"));
    await waitFor(() => expect(signInMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("too_many_login_attempts")).toBeInTheDocument();
  });

  it("still shows the generic message for an unknown error", async () => {
    signInMock.mockResolvedValue({ error: "something-unmapped" });
    renderLogin();
    await fillCredentials();

    fireEvent.submit(screen.getByTestId("login-form"));

    expect(await screen.findByText("something_went_wrong")).toBeInTheDocument();
    expect(screen.queryByText("too_many_login_attempts")).not.toBeInTheDocument();
  });
});

describe("login page signup link", () => {
  // Next replaces NEXT_PUBLIC_* in browser code only when `process` is the global. The Biome autofix for
  // noProcessGlobal adds this import, after which the link shows even with NEXT_PUBLIC_DISABLE_SIGNUP=true.
  it("does not import node:process, so NEXT_PUBLIC_DISABLE_SIGNUP reaches the browser", () => {
    expect(readFileSync(join(__dirname, "login-view.tsx"), "utf8")).not.toMatch(/from "(node:)?process"/);
  });
});

describe("app name", () => {
  it("is the heading of the sign-in page", () => {
    renderLogin();
    expect(screen.getByRole("heading", { name: APP_NAME })).toBeInTheDocument();
  });
});
