import { APP_NAME } from "@calcom/lib/constants";
import Link from "next/link";
import { ContactLink, LegalPage, List, OPERATOR, Section } from "./components/LegalPage";

export default function TermsView() {
  return (
    <LegalPage title="Terms of Use" updated="22 December 2026">
      <p className="mt-6">
        These terms are between you and {OPERATOR} (“we”), which runs {APP_NAME} for REIN, the Regional
        Entrepreneurship Innovation Network. By creating an account or booking a meeting, you agree to them.
        If you don’t agree, please don’t use {APP_NAME}.
      </p>

      <Section title="Who it is for">
        <p>
          {APP_NAME} is free. Accounts are for REIN’s team and the people we invite. Anyone with a booking
          link can book a meeting without an account. You must be at least 18 years old.
        </p>
      </Section>

      <Section title="Your account">
        <p>
          Give correct details, keep your password private, and tell us quickly if you think someone else has
          used your account. You are responsible for what happens in it.
        </p>
      </Section>

      <Section title="Using it fairly">
        <p>Don’t use {APP_NAME} to:</p>
        <List>
          <li>break the law, or harass or mislead anyone;</li>
          <li>send spam or make bookings that you don’t intend to keep;</li>
          <li>get into accounts or data that aren’t yours, or disrupt the service;</li>
          <li>collect other people’s personal data for a purpose they haven’t agreed to.</li>
        </List>
      </Section>

      <Section title="Your content">
        <p>
          What you enter stays yours. You allow us to store it and share it with the people and services
          involved, only as needed to run {APP_NAME}. Our{" "}
          <Link className="text-emphasis underline" href="/privacy">
            Privacy Policy
          </Link>{" "}
          explains how we handle personal data.
        </p>
      </Section>

      <Section title="Meetings and other services">
        <p>
          Meetings are arranged between the host and the person who books. We are not responsible for what
          happens in them. If you connect another service, such as a calendar or video provider, that
          provider’s terms apply to it.
        </p>
      </Section>

      <Section title="Availability">
        <p>
          We provide {APP_NAME} as it is. We try to keep it running and accurate, but we can’t promise that it
          will always be available or free of errors, or that every email or reminder will arrive. Please
          confirm important meetings another way. We may change or stop the service, and will give account
          holders notice when we reasonably can.
        </p>
      </Section>

      <Section title="Ending use">
        <p>
          You can stop using {APP_NAME} and delete your account at any time. We may suspend or close an
          account that breaks these terms or puts others at risk.
        </p>
      </Section>

      <Section title="Our responsibility">
        <p>
          As far as the law allows, we are not liable for indirect losses, or for lost income, data or
          opportunities, that come from using {APP_NAME}. Nothing in these terms limits a liability or a right
          that the law does not allow us to limit.
        </p>
      </Section>

      <Section title="Law">
        <p>The laws of India apply to these terms, and the courts in Nagpur deal with any dispute.</p>
      </Section>

      <Section title="Changes and contact">
        <p>
          If we change these terms, we will update the date at the top and tell account holders about
          important changes by email. Questions? Write to <ContactLink />.
        </p>
      </Section>
    </LegalPage>
  );
}
