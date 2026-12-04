import { ComingNext } from "./ComingNext";

export default function StudentsPage() {
  return (
    <ComingNext
      title="Students"
      lead="The roster for {section}: names, PINs and requests."
      will={[
        "Add students one by one or import a class list from a CSV file",
        "Reset a PIN when a student asks, and approve name corrections",
        "Unlock a student after too many wrong PINs, or set a student inactive"
      ]}
      meanwhile="Pending requests and locked students are counted on Class day, so you can see what is waiting."
    />
  );
}
