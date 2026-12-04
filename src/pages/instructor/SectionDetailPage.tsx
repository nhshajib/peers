import { ComingNext } from "./ComingNext";

export default function SectionDetailPage() {
  return (
    <ComingNext
      title="Section settings"
      lead="Settings for {section}."
      will={[
        "Rename the section and move it to another term",
        "Require a claim code before a student's first sign-in",
        "Copy booking rules and dates to your other sections"
      ]}
    />
  );
}
