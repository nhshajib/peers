import { ComingNext } from "@/pages/instructor/ComingNext";

export default function InstructorProfilePage() {
  return (
    <ComingNext
      title="Profile and security"
      lead="Your name, time zone and sign-in security."
      will={[
        "Change the name students see and your time zone",
        "Set up two-step sign-in and save backup codes",
        "Delete your account and everything in it"
      ]}
      meanwhile="To change your password now, sign out and use Forgot password on the sign-in page."
    />
  );
}
