import type { PageProps } from "app/_types";
import { redirect } from "next/navigation";

// Kept for saved links. An app's sign-in can also still be on its way back here, with an error to show.
const Page = async ({ searchParams }: PageProps) => {
  const { error } = await searchParams;
  redirect(typeof error === "string" ? `/connections?error=${encodeURIComponent(error)}` : "/connections");
};

export default Page;
