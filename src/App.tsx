import { lazy, Suspense } from "react";
import { load } from "@/lib/routes";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ScrollToTop } from "@/components/ScrollToTop";
import { PageLoader } from "@/components/PageLoader";

// Every page is lazy-loaded; route-level splitting is the only code split.
const Landing = lazy(() => load("landing"));
const StudentLayout = lazy(() => load("studentLayout"));
const DashboardHome = lazy(() => load("studentHome"));
const SubmitFeedback = lazy(() => load("submitFeedback"));
const MyFeedbackPage = lazy(() => load("myFeedback"));
const BookSlotPage = lazy(() => load("bookSlot"));
const ManageBookingsPage = lazy(() => load("manageBookings"));
const StudentProfilePage = lazy(() => load("studentProfile"));
const StudentSettingsPage = lazy(() => load("studentSettings"));
const InstructorLogin = lazy(() => load("instructorLogin"));
const InstructorLayout = lazy(() => load("instructorLayout"));
const InstructorDashboard = lazy(() => load("instructorDashboard"));
const SectionsPage = lazy(() => load("sections"));
const SectionDetailPage = lazy(() => load("sectionDetail"));
const StudentsPage = lazy(() => load("students"));
const SchedulePage = lazy(() => load("schedule"));
const LiveClassPage = lazy(() => load("liveClass"));
const FeedbackPage = lazy(() => load("feedback"));
const InstructorProfilePage = lazy(() => load("instructorProfile"));
const InstructorLegalPage = lazy(() => load("legal"));
const ResetPasswordPage = lazy(() => load("resetPassword"));
const EmailVerifiedPage = lazy(() => load("emailVerified"));
const AccountDeletedPage = lazy(() => load("accountDeleted"));
const PrivacyPolicy = lazy(() => load("privacy"));
const TermsPage = lazy(() => load("terms"));
const AdminVaultPage = lazy(() => load("vault"));
const NotFound = lazy(() => load("notFound"));
// Dev-only component gallery; the branch is dropped from production builds.
const UiGallery = import.meta.env.DEV ? lazy(() => import("@/dev/UiGallery")) : null;

/** `/signin` (and the old `/login`) go to `/`, keeping `state.from` and `state.reason` for after sign-in. */
export function ToHome() {
  const { state, search } = useLocation();
  return <Navigate to={{ pathname: "/", search }} replace state={state} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ScrollToTop />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              {/* Student sign-in lives on the home page now. */}
              <Route path="/signin" element={<ToHome />} />

              <Route path="/dashboard" element={<StudentLayout />}>
                <Route index element={<DashboardHome />} />
                <Route path="submit-feedback" element={<SubmitFeedback />} />
                <Route path="feedback" element={<MyFeedbackPage />} />
                <Route path="book-slot" element={<BookSlotPage />} />
                <Route path="manage-bookings" element={<ManageBookingsPage />} />
                <Route path="profile" element={<StudentProfilePage />} />
                <Route path="settings" element={<StudentSettingsPage />} />
              </Route>
              <Route path="/settings" element={<Navigate to="/dashboard/settings" replace />} />

              <Route path="/instructor" element={<InstructorLogin />} />
              <Route path="/instructor/reset-password" element={<ResetPasswordPage />} />
              <Route path="/instructor/email-verified" element={<EmailVerifiedPage />} />
              <Route path="/instructor/account-deleted" element={<AccountDeletedPage />} />
              <Route path="/instructor" element={<InstructorLayout />}>
                <Route path="dashboard" element={<InstructorDashboard />} />
                <Route path="sections" element={<SectionsPage />} />
                <Route path="sections/:id" element={<SectionDetailPage />} />
                <Route path="students" element={<StudentsPage />} />
                <Route path="schedule" element={<SchedulePage />} />
                <Route path="live/:codeId" element={<LiveClassPage />} />
                <Route path="feedback" element={<FeedbackPage />} />
                <Route path="profile" element={<InstructorProfilePage />} />
                <Route path="legal" element={<InstructorLegalPage />} />
                <Route path="vault" element={<AdminVaultPage />} />
              </Route>

              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/terms" element={<TermsPage />} />
              {UiGallery ? <Route path="/__ui" element={<UiGallery />} /> : null}

              {/* Legacy paths: redirects only */}
              <Route path="/submit-feedback" element={<Navigate to="/dashboard/submit-feedback" replace />} />
              <Route path="/view-feedback" element={<Navigate to="/dashboard/feedback" replace />} />
              <Route path="/login" element={<ToHome />} />
              <Route path="/privacy-policy" element={<Navigate to="/privacy" replace />} />
              <Route path="/terms-of-service" element={<Navigate to="/terms" replace />} />
              <Route path="/instructor/locked-students" element={<Navigate to="/instructor/students" replace />} />

              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
