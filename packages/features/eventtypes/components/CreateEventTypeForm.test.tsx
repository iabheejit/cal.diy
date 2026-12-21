import { render, screen } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import CreateEventTypeForm from "./CreateEventTypeForm";

vi.mock("@calcom/lib/hooks/useLocale", () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock("@calcom/atoms/hooks/useIsPlatform", () => ({ useIsPlatform: () => false }));
vi.mock("@calcom/ui/components/editor", () => ({ Editor: () => null }));

const Harness = ({ hideUrlPrefix }: { hideUrlPrefix?: boolean }) => {
  const form = useForm({ defaultValues: { length: 15 } });
  return (
    <CreateEventTypeForm
      form={form}
      isManagedEventType={false}
      handleSubmit={vi.fn()}
      isPending={false}
      urlPrefix="https://cal.example.com"
      pageSlug="team/acme"
      hideUrlPrefix={hideUrlPrefix}
      SubmitButton={() => null}
    />
  );
};

describe("CreateEventTypeForm URL prefix", () => {
  it("shows the prefix and page slug by default", () => {
    render(<Harness />);
    expect(screen.getByText("/team/acme/")).toBeInTheDocument();
  });

  it("hides the prefix and page slug when hideUrlPrefix is set", () => {
    render(<Harness hideUrlPrefix />);
    expect(screen.queryByText(/team\/acme/)).not.toBeInTheDocument();
    expect(screen.queryByText(/cal\.example\.com/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("url")).toBeInTheDocument();
  });
});
