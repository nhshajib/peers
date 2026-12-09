/**
 * One place for every lazy page import, so links can prefetch a page's code on
 * hover, focus or touch before the user clicks, and idle time can warm likely next pages.
 */
const loaders = {
  landing: () => import("@/pages/Landing"),
  studentLayout: () => import("@/pages/student/StudentLayout"),
  studentHome: () => import("@/pages/student/DashboardHome"),
  submitFeedback: () => import("@/pages/SubmitFeedback"),
  myFeedback: () => import("@/pages/student/MyFeedbackPage"),
  bookSlot: () => import("@/pages/student/BookSlotPage"),
  manageBookings: () => import("@/pages/student/ManageBookingsPage"),
  studentProfile: () => import("@/pages/student/StudentProfilePage"),
  studentSettings: () => import("@/pages/student/StudentSettingsPage"),
  instructorLogin: () => import("@/pages/instructor/InstructorLogin"),
  instructorLayout: () => import("@/pages/instructor/InstructorLayout"),
  instructorDashboard: () => import("@/pages/instructor/Dashboard"),
  sections: () => import("@/pages/instructor/SectionsPage"),
  sectionDetail: () => import("@/pages/instructor/SectionDetailPage"),
  students: () => import("@/pages/instructor/StudentsPage"),
  schedule: () => import("@/pages/instructor/SchedulePage"),
  liveClass: () => import("@/pages/instructor/LiveClassPage"),
  feedback: () => import("@/pages/instructor/FeedbackPage"),
  instructorProfile: () => import("@/pages/InstructorProfilePage"),
  legal: () => import("@/pages/InstructorLegalPage"),
  resetPassword: () => import("@/pages/ResetPasswordPage"),
  emailVerified: () => import("@/pages/EmailVerifiedPage"),
  accountDeleted: () => import("@/pages/AccountDeletedPage"),
  privacy: () => import("@/pages/PrivacyPolicy"),
  terms: () => import("@/pages/TermsPage"),
  vault: () => import("@/pages/AdminVaultPage"),
  notFound: () => import("@/pages/NotFound"),
} as const;

export type RouteKey = keyof typeof loaders;

const started = new Set<RouteKey>();

export function load<K extends RouteKey>(key: K) {
  started.add(key);
  return loaders[key]();
}

/** Start downloading a page's code. Safe to call many times. */
export function prefetchRoute(key: RouteKey) {
  if (started.has(key)) return;
  started.add(key);
  loaders[key]().catch(() => started.delete(key));
}

/** Map a pathname to its page so links can prefetch by href. */
export function routeKeyForPath(path: string): RouteKey | null {
  const p = path.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const table: Array<[RegExp, RouteKey]> = [
    [/^\/$/, "landing"],
    [/^\/signin$/, "landing"],
    [/^\/dashboard$/, "studentHome"],
    [/^\/dashboard\/submit-feedback$/, "submitFeedback"],
    [/^\/dashboard\/feedback$/, "myFeedback"],
    [/^\/dashboard\/book-slot$/, "bookSlot"],
    [/^\/dashboard\/manage-bookings$/, "manageBookings"],
    [/^\/dashboard\/profile$/, "studentProfile"],
    [/^\/dashboard\/settings$/, "studentSettings"],
    [/^\/instructor$/, "instructorLogin"],
    [/^\/instructor\/dashboard$/, "instructorDashboard"],
    [/^\/instructor\/sections$/, "sections"],
    [/^\/instructor\/sections\/[^/]+$/, "sectionDetail"],
    [/^\/instructor\/students$/, "students"],
    [/^\/instructor\/schedule$/, "schedule"],
    [/^\/instructor\/feedback$/, "feedback"],
    [/^\/instructor\/profile$/, "instructorProfile"],
    [/^\/instructor\/legal$/, "legal"],
    [/^\/instructor\/vault$/, "vault"],
    [/^\/privacy$/, "privacy"],
    [/^\/terms$/, "terms"],
    [/^\/instructor\/reset-password$/, "resetPassword"],
  ];
  return table.find(([re]) => re.test(p))?.[1] ?? null;
}

/** Warm likely next pages once the browser is idle. */
export function prefetchWhenIdle(keys: RouteKey[]) {
  const run = () => keys.forEach(prefetchRoute);
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 1500);
}
