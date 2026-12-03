/**
 * Mock data for the shells until StudentContext and the instructor session land.
 * TODO(StudentContext, InstructorContext): replace every import of this file.
 */
export const mockStudent = {
  name: "Maya Okafor",
  initials: "MO",
  sectionLabel: "Section 004",
  unreadMessages: 1,
} as const;

export type MockSection = {
  id: string;
  name: string;
  meeting: string;
  room: string;
  rosterSize: number;
};

export const mockSections: ReadonlyArray<MockSection> = [
  { id: "004", name: "Section 004", meeting: "Mon, Wed, Fri at 9:05 AM", room: "Hollins 212", rosterSize: 24 },
  { id: "011", name: "Section 011", meeting: "Tue, Thu at 1:25 PM", room: "Hollins 108", rosterSize: 22 },
  { id: "017", name: "Section 017", meeting: "Mon, Wed at 3:35 PM", room: "Burruss 230", rosterSize: 25 },
];

export const mockInstructor = {
  name: "Dr. Dana Alvarez",
  initials: "DA",
  role: "Instructor",
  courseLabel: "COMM 1100, Fall 2026",
  feedbackHeld: 2,
} as const;
