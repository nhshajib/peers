import { Sheet, SheetContent, SheetTitle } from "@/components/ui/Dialog";
import { SidebarBody, type SidebarProps } from "./sidebar";

/** Below 1024 px the sidebar lives in a bottom sheet opened from the top bar. */
export default function MobileMenu({
  open,
  onOpenChange,
  ...sidebar
}: SidebarProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent aria-describedby={undefined} className="flex flex-col gap-5 bg-paper-2">
        <SheetTitle>Menu</SheetTitle>
        <SidebarBody {...sidebar} />
      </SheetContent>
    </Sheet>
  );
}
