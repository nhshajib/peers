import { LegalLayout, type LegalSection } from "@/pages/legal/LegalLayout";

const sections: LegalSection[] = [
  {
    id: "what-this-is",
    title: "What PeerFeedback is",
    body: (
      <>
        <p>
          PeerFeedback is a class tool for university public speaking courses. Students rate the speeches they watch,
          book their own speaking slots and read the feedback classmates wrote for them. Instructors run the roster, the
          speaking schedule and the release of feedback.
        </p>
        <p>
          Your course instructor decides to use PeerFeedback for the class and is responsible for the data of that
          section. This notice explains what the tool keeps, who can see it and how long it stays.
        </p>
      </>
    ),
  },
  {
    id: "what-we-store",
    title: "What is stored",
    body: (
      <>
        <p>Only what the class needs to run:</p>
        <ul>
          <li>
            <strong>Your name and section.</strong> Your instructor adds the class roster. A university ID number may be
            added to match you to the official class list; it is stored encrypted and is never shown back on screen.
          </li>
          <li>
            <strong>Your PIN, hashed.</strong> The four-digit PIN you choose is stored only as a one-way hash, so nobody,
            including the instructor, can read it.
          </li>
          <li>
            <strong>Ratings and comments you write</strong> about classmates’ speeches, with the day and the speech type.
          </li>
          <li>
            <strong>Your bookings</strong>: the speaking slots you hold, book, move or cancel, and any swap waitlist you
            join.
          </li>
          <li>
            <strong>Participation days</strong>: the class days on which you submitted ratings, which count toward
            participation.
          </li>
          <li>
            <strong>Requests you send</strong>, such as a PIN reset or a name correction.
          </li>
          <li>
            <strong>Sign-in security logs</strong>: failed and successful sign-ins, lockouts and similar events, with the
            network address and browser type they came from. These protect accounts from guessing.
          </li>
        </ul>
        <p>For instructors: the email address, display name, time zone and password of the instructor account.</p>
      </>
    ),
  },
  {
    id: "what-we-do-not",
    title: "What is not collected",
    body: (
      <>
        <ul>
          <li>No student email address, phone number or photo.</li>
          <li>No advertising, no analytics trackers and no tracking cookies.</li>
          <li>Nothing is sold or shared for marketing.</li>
        </ul>
        <p>
          Your browser keeps a session token so you stay signed in, plus a few small preferences such as the light or
          dark theme. A student session ends when you sign out or close the browser tab. You can clear all of it at any
          time in your browser settings.
        </p>
      </>
    ),
  },
  {
    id: "who-sees-what",
    title: "Who sees what",
    body: (
      <>
        <ul>
          <li>
            <strong>Presenters</strong> see the ratings and comments written about their own speeches, as soon as
            a classmate submits them. The instructor can hide a comment. Comments are anonymous to the presenter: the author’s name is never shown.
          </li>
          <li>
            <strong>Your instructor</strong> sees the roster, every rating and comment with the name of the person who
            wrote it, bookings, participation days and requests for their own sections. This lets them catch unkind
            comments and count participation fairly.
          </li>
          <li>
            <strong>Classmates</strong> may see the speaking schedule and which slots are taken, if the instructor shows
            it. They never see your ratings, your comments or your PIN.
          </li>
          <li>
            <strong>Other instructors</strong> cannot see your section.
          </li>
        </ul>
        <p>
          A presenter can report a comment they think crosses a line. The instructor reviews reported comments and can
          hide them.
        </p>
      </>
    ),
  },
  {
    id: "retention",
    title: "How long it is kept",
    body: (
      <>
        <p>
          Course data lives with its section. When your instructor deletes the section at the end of term, the roster,
          ratings, comments, bookings, participation days and requests of that section are deleted with it. If an
          instructor deletes their account, all of their sections are deleted too.
        </p>
        <p>
          Some records clear themselves sooner: expired sign-in sessions after a day, old submit codes after 30 days,
          and sign-in security logs after 180 days.
        </p>
      </>
    ),
  },
  {
    id: "your-choices",
    title: "Seeing, fixing or deleting your data",
    body: (
      <>
        <p>
          Your course instructor is the person to ask. They can show you what is stored about you, correct your name,
          reset your PIN, take back a comment you regret or remove you from the section.
        </p>
        <p>
          You can also send a name correction or a PIN reset request from the sign-in page. Your university may give you
          further rights over your education records; your instructor can point you to the right office.
        </p>
      </>
    ),
  },
  {
    id: "processors",
    title: "Services that run PeerFeedback",
    body: (
      <>
        <ul>
          <li>
            <strong>Supabase</strong> hosts the database and the server functions that check sign-ins and save ratings
            and bookings.
          </li>
          <li>
            <strong>Vercel</strong> serves the website itself to your browser.
          </li>
        </ul>
        <p>
          If an instructor turns on coaching insights with their own key for an AI service (Google Gemini, OpenRouter or
          Groq), the comments and averages for a presenter are sent to that service to draft coaching tips. Roster
          names, email addresses and long numbers are removed from the text first.
        </p>
        <p>These services process the data only to run the tool.</p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        Connections are encrypted. PINs are hashed, university ID numbers are encrypted, and repeated wrong PINs or
        passwords lock sign-in for a while. Every request is checked on the server, so one section’s data cannot be read
        from another.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this notice",
    body: (
      <p>
        If what the tool collects or shares changes, this page changes first and the date at the top moves. Questions
        about this notice go to your course instructor.
      </p>
    ),
  },
];

export default function PrivacyPolicy() {
  return (
    <LegalLayout
      title="Privacy notice"
      lead={
        <p>
          What PeerFeedback keeps about you, who can see it and for how long, in plain words. The short version: your name
          and section, a hashed PIN and the ratings, bookings and days that make up the class. No email address, no ads,
          no tracking.
        </p>
      }
      sections={sections}
      other={{ to: "/terms", label: "Terms of use" }}
    />
  );
}
