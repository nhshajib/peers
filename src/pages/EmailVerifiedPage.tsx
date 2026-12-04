import ResetPasswordPage from "./ResetPasswordPage";

/**
 * Invitation emails link here (super-admin invite, redirectTo /instructor/email-verified).
 * Following the link confirms the address and signs the new instructor in, so the next
 * step is the first password: the same flow as a password reset, worded as a welcome.
 */
export default function EmailVerifiedPage() {
  return <ResetPasswordPage arrival="invite" />;
}
