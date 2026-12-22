import { APP_NAME } from "@calcom/lib/constants";
import { ContactLink, LegalPage, List, OPERATOR, Section } from "./components/LegalPage";

export default function PrivacyView() {
  return (
    <LegalPage title="Privacy Policy" updated="22 December 2026">
      <p className="mt-6">
        {APP_NAME} is the scheduling tool of REIN, the Regional Entrepreneurship Innovation Network. It is run
        by {OPERATOR} (“we”). This policy covers {APP_NAME} only: people who have an account, and people who
        book a meeting with them.
      </p>

      <Section title="What we collect">
        <List>
          <li>
            <strong>When you book a meeting:</strong> your name, email address, time zone and language, the
            time you choose, the guests you add, and your answers to the questions on the booking form. Some
            forms also ask for a phone number.
          </li>
          <li>
            <strong>When you have an account:</strong> your name, username, email address, password (stored
            only as a hash), profile details, working hours, event types, teams and bookings.
          </li>
          <li>
            <strong>When you connect a calendar or video service:</strong> the access that you approve,
            details of the calendars you select, and the busy times needed to avoid double bookings.
          </li>
          <li>
            <strong>Technical data:</strong> your IP address and basic request details, used to run the
            service, limit abuse and fix faults.
          </li>
        </List>
        <p>Please don’t put sensitive information, such as health or financial details, in a booking form.</p>
      </Section>

      <Section title="How we use it">
        <List>
          <li>To show free times, make bookings, and let you change or cancel them.</li>
          <li>To send emails about bookings, team invites and your account.</li>
          <li>To keep the service secure and working.</li>
        </List>
        <p>
          We don’t sell personal data or show advertising, and we don’t add analytics or advertising trackers
          to {APP_NAME}. A host can connect an analytics service to their own booking pages.
        </p>
      </Section>

      <Section title="Who can see it">
        <List>
          <li>
            <strong>The people in the meeting.</strong> The host sees what you enter in the booking form.
            Hosts and guests can see each other’s names and email addresses in emails and calendar invites.
          </li>
          <li>
            <strong>Team admins,</strong> for bookings and members of their team.
          </li>
          <li>
            <strong>Companies that run parts of the service for us:</strong> Railway hosts the app and its
            database in Singapore. UnitPost sends our emails through Amazon Web Services in the United States.
            UI Avatars draws a placeholder picture from the name, or the email address if there is no name, of
            a person without a photo.
          </li>
          <li>
            <strong>Services that a host connects,</strong> such as a calendar or video provider. They receive
            the meeting details they need and handle them under their own policies.
          </li>
          <li>
            <strong>Authorities,</strong> when the law requires it.
          </li>
        </List>
        <p>This means that your data may be stored and handled outside India.</p>
      </Section>

      <Section title="Google account data">
        <p>
          If you connect Google Calendar, we read your basic Google profile, your list of calendars, and the
          events in them to find when you are busy. If you choose to show your calendar while booking, we also
          display the titles of those events to you. We create, change or delete the events for your bookings.
          We use this data only to provide scheduling. Our use of information received from Google APIs
          follows the{" "}
          <a
            className="text-emphasis underline"
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer">
            Google API Services User Data Policy
          </a>
          , including its Limited Use requirements. You can disconnect Google in {APP_NAME} or in your Google
          account settings at any time.
        </p>
      </Section>

      <Section title="Cookies">
        <p>
          We use only the cookies and browser storage needed to sign you in, protect forms and remember
          settings such as your theme. If a host connects an analytics service to their booking pages, that
          service may set its own cookies there.
        </p>
      </Section>

      <Section title="How long we keep it">
        <p>
          We keep account data while the account exists, and bookings while the host’s account exists or until
          we are asked to delete them. Deleting an account also deletes its bookings here, but not events
          already added to anyone’s calendar. Backup copies can remain for some months after that.
        </p>
      </Section>

      <Section title="Your choices">
        <p>
          You can ask for a copy of your data, or ask us to correct or delete it, and you can withdraw your
          consent. Account holders can change their details or delete their account in the settings. For
          anything else, or to make a complaint, write to <ContactLink />. If we don’t resolve a complaint,
          you may have the right to take it to the data protection authority where you live.
        </p>
      </Section>

      <Section title="Children">
        <p>
          {APP_NAME} is not meant for anyone under 18. If a child has given us personal data, tell us and we
          will delete it.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          If we change this policy, we will update the date at the top. We will tell account holders about
          important changes by email.
        </p>
      </Section>
    </LegalPage>
  );
}
