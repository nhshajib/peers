import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ScrollToTop } from "@/components/ScrollToTop";
import { PageLoader } from "@/components/PageLoader";

// Every page is lazy-loaded; route-level splitting is the only code split.
const Index = lazy(() => import("@/pages/Index"));
const StudentLayout = lazy(() => import("@/pages/student/StudentLayout"));
const DashboardHome = lazy(() => import("@/pages/student/DashboardHome"));
const SubmitFeedback = lazy(() => import("@/pages/SubmitFeedback"));
const MyFeedbackPage = lazy(() => import("@/pages/student/MyFeedbackPage"));
const BookSlotPage = lazy(() => import("@/pages/student/BookSlotPage"));
const ManageBookingsPage = lazy(() => import("@/pages/student/ManageBookingsPage"));
const StudentProfilePage = lazy(() => import("@/pages/student/StudentProfilePage"));
const StudentSettingsPage = lazy(() => import("@/pages/student/StudentSettingsPage"));
const InstructorLogin = lazy(() => import("@/pages/instructor/InstructorLogin"));
const InstructorLayout = lazy(() => import("@/pages/instructor/InstructorLayout"));
const InstructorDashboard = lazy(() => import("@/pages/instructor/Dashboard"));
const SectionsPage = lazy(() => import("@/pages/instructor/SectionsPage"));
const SectionDetailPage = lazy(() => import("@/pages/instructor/SectionDetailPage"));
const StudentsPage = lazy(() => import("@/pages/instructor/StudentsPage"));
const SchedulePage = lazy(() => import("@/pages/instructor/SchedulePage"));
const FeedbackPage = lazy(() => import("@/pages/instructor/FeedbackPage"));
const InstructorProfilePage = lazy(() => import("@/pages/InstructorProfilePage"));
const InstructorLegalPage = lazy(() => import("@/pages/InstructorLegalPage"));
const ResetPasswordPage = lazy(() => import("@/pages/ResetPasswordPage"));
const EmailVerifiedPage = lazy(() => import("@/pages/EmailVerifiedPage"));
const AccountDeletedPage = lazy(() => import("@/pages/AccountDeletedPage"));
const PrivacyPolicy = lazy(() => import("@/pages/PrivacyPolicy"));
const AdminVaultPage = lazy(() => import("@/pages/AdminVaultPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ScrollToTop />
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Index />} />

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
                <Route path="feedback" element={<FeedbackPage />} />
                <Route path="profile" element={<InstructorProfilePage />} />
                <Route path="legal" element={<InstructorLegalPage />} />
                <Route path="vault" element={<AdminVaultPage />} />
              </Route>

              <Route path="/privacy" element={<PrivacyPolicy />} />

              {/* Legacy paths: redirects only */}
              <Route path="/submit-feedback" element={<Navigate to="/dashboard/submit-feedback" replace />} />
              <Route path="/view-feedback" element={<Navigate to="/dashboard/feedback" replace />} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/privacy-policy" element={<Navigate to="/privacy" replace />} />
              <Route path="/instructor/locked-students" element={<Navigate to="/instructor/students" replace />} />

              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
