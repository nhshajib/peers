import { ComingNext } from "./ComingNext";

export default function FeedbackPage() {
  return (
    <ComingNext
      title="Feedback"
      lead="Ratings and comments written in {section}."
      will={[
        "Read every rating and comment, with the author's name, before students see it",
        "Hide or edit a comment, and clear a report from a presenter",
        "Release feedback to one presenter, a whole speech day or the section"
      ]}
      meanwhile="Class day shows how many ratings are written and how many are released."
    />
  );
}
