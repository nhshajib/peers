import { TLink } from "@/components/nav/TLink";
import { LegalLayout, type LegalSection } from "@/pages/legal/LegalLayout";

const link = "font-medium text-foreground underline underline-offset-[3px]";

const sections: LegalSection[] = [
  {
    id: "using",
    title: "Using PeerFeedback",
    body: (
      <>
        <p>
          PeerFeedback is provided for university public speaking courses whose instructor has set up a section. By
          signing in you agree to use it for that course, in the way your instructor asks.
        </p>
        <p>
          These terms sit beside your university’s own rules on conduct and academic integrity. Where they differ, the
          university’s rules come first.
        </p>
      </>
    ),
  },
  {
    id: "your-account",
    title: "Your sign-in",
    body: (
      <ul>
        <li>Sign in only as yourself. Do not use a classmate’s name or PIN, even with their permission.</li>
        <li>Keep your PIN to yourself. If someone else may know it, ask your instructor to reset it.</li>
        <li>On a shared computer, sign out when you finish.</li>
        <li>Instructors keep their password private and use two-step sign-in where they can.</li>
      </ul>
    ),
  },
  {
    id: "feedback",
    title: "Writing feedback",
    body: (
      <>
        <p>Feedback is there to help a classmate speak better next time. When you rate and comment:</p>
        <ul>
          <li>Rate the speech you watched, honestly, against the criteria shown.</li>
          <li>Be specific and kind. Say what worked and one thing to try.</li>
          <li>No insults, slurs, threats or comments about someone’s identity, body or private life.</li>
          <li>Rate only when you were there. Submit codes are for the people in the room.</li>
        </ul>
        <p>
          Comments are anonymous to the presenter but not to your instructor, who sees who wrote each one. Your instructor
          can hide or edit a comment, and breaking these rules may be handled under your course’s conduct policy.
        </p>
      </>
    ),
  },
  {
    id: "bookings",
    title: "Booking speaking slots",
    body: (
      <ul>
        <li>Book only the slots you mean to use, and only within the limits your instructor sets.</li>
        <li>A hold keeps a slot for you for a short time. Confirm it or let it go so others can book.</li>
        <li>Your instructor may move, swap or cancel a booking when the class needs it.</li>
      </ul>
    ),
  },
  {
    id: "fair-use",
    title: "Fair use of the service",
    body: (
      <p>
        Do not try to read data that is not yours, guess PINs or passwords, overload the service or get around its limits.
        Attempts like these are logged, lock sign-in and may be reported to the university.
      </p>
    ),
  },
  {
    id: "grades",
    title: "Grades and participation",
    body: (
      <p>
        PeerFeedback counts the days you took part and keeps the feedback. Your instructor decides how any of it counts
        toward your grade. If a count looks wrong, ask your instructor; they can see the record and correct it.
      </p>
    ),
  },
  {
    id: "privacy",
    title: "Your data",
    body: (
      <p>
        The{" "}
        <TLink to="/privacy" className={link}>
          privacy notice
        </TLink>{" "}
        explains what is stored, who sees it and when it is deleted.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability",
    body: (
      <p>
        The tool is offered as it is. It is built to be reliable on class days, but it can be unavailable at times, for
        example during maintenance. If something stops you from rating or booking before a deadline, tell your instructor
        as soon as you can.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        When these terms change, this page changes and the date at the top moves. Questions go to your course instructor.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalLayout
      title="Terms of use"
      lead={
        <p>
          The few rules that keep peer feedback fair and useful. In short: sign in as yourself, write feedback you would
          want to receive, and book only the slots you need.
        </p>
      }
      sections={sections}
      other={{ to: "/privacy", label: "Privacy notice" }}
    />
  );
}
