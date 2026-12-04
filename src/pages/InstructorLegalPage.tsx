import { TLink } from "@/components/nav/TLink";
import { ComingNext } from "@/pages/instructor/ComingNext";

const link = "font-medium text-foreground underline underline-offset-[3px]";

export default function InstructorLegalPage() {
  return (
    <ComingNext
      title="Terms and privacy"
      lead="The documents that cover this tool."
      will={["Read the current terms and privacy notice from inside the app", "See when each document last changed"]}
      meanwhile={
        <>
          Both are public now: read the{" "}
          <TLink to="/privacy" className={link}>
            privacy notice
          </TLink>{" "}
          and the{" "}
          <TLink to="/terms" className={link}>
            terms of use
          </TLink>
          .
        </>
      }
    />
  );
}
