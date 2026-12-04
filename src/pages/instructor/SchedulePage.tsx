import { ComingNext } from "./ComingNext";

export default function SchedulePage() {
  return (
    <ComingNext
      title="Schedule and codes"
      lead="Who presents when in {section}, and the submit code for each class day."
      will={[
        "Build the running order for each speech day and publish it to students",
        "Create, renew or turn off the submit code students enter to rate",
        "Open booking windows and add slots for each speech"
      ]}
      meanwhile="Today's codes and running order are already on Class day."
    />
  );
}
