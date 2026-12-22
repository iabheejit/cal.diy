import { APP_NAME, SUPPORT_MAIL_ADDRESS } from "@calcom/lib/constants";
import Link from "next/link";
import type { ReactNode } from "react";

export const OPERATOR = "Vruksh Ecosystem Foundation";

export function ContactLink() {
  return (
    <a className="text-emphasis underline" href={`mailto:${SUPPORT_MAIL_ADDRESS}`}>
      {SUPPORT_MAIL_ADDRESS}
    </a>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 space-y-3">
      <h2 className="font-semibold text-emphasis text-lg">{title}</h2>
      {children}
    </section>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 ps-5">{children}</ul>;
}

// Legal text is kept in English in one place instead of the translation files: a machine translation
// would be a different agreement.
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main lang="en" className="mx-auto max-w-2xl px-4 py-12 text-default text-sm leading-6">
      <p className="font-semibold text-emphasis">{APP_NAME}</p>
      <h1 className="mt-2 font-bold text-3xl text-emphasis">{title}</h1>
      <p className="mt-2 text-subtle">Last updated {updated}</p>
      {children}
      <footer className="mt-12 border-subtle border-t pt-6 text-subtle">
        <p>
          {OPERATOR}, a Section 8 non-profit registered in India. CIN U74999MH2018NPL316952. Nagpur, India.
        </p>
        <p className="mt-2 space-x-4">
          <Link className="underline" href="/privacy">
            Privacy Policy
          </Link>
          <Link className="underline" href="/terms">
            Terms
          </Link>
        </p>
      </footer>
    </main>
  );
}
