import { ComingNext } from "./ComingNext";

export default function SectionsPage() {
  return (
    <ComingNext
      title="Sections and settings"
      lead="Sections, terms and speech types for this course."
      will={[
        "Create a section for each class meeting and name it the way students know it",
        "Choose what students see, and turn sign-in or the booking schedule on and off",
        "Set the five rating criteria and the speech types for the term"
      ]}
    />
  );
}
