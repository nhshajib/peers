import * as Menu from "@radix-ui/react-dropdown-menu";
import { Icon } from "@/components/ui/Icon";
import type { MockSection } from "@/dev/mock";
import { switcherClass, switcherLabel, SwitcherFace } from "./sidebar";

type Props = {
  sections: ReadonlyArray<MockSection>;
  current: MockSection;
  onChange: (id: string) => void;
};

/** Section switcher card: a Radix dropdown listing sections with meeting time, room and roster size. */
export default function SectionSwitcher({ sections, current, onChange }: Props) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger aria-label={switcherLabel(current)} className={switcherClass}>
        <SwitcherFace section={current} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="pf-menu z-50 w-[var(--radix-dropdown-menu-trigger-width)] min-w-[232px] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay"
        >
          <Menu.Label className="px-2.5 pb-1 pt-1.5 text-label font-medium text-ink-2">Switch section</Menu.Label>
          <Menu.RadioGroup value={current.id} onValueChange={onChange}>
            {sections.map((s) => (
              <Menu.RadioItem
                key={s.id}
                value={s.id}
                className="grid min-h-11 cursor-pointer grid-cols-[1fr_20px] items-center gap-x-2 rounded px-2.5 py-2 outline-none data-[highlighted]:bg-accent"
              >
                <span className="min-w-0">
                  <span className="tnum block text-small font-semibold">{s.name}</span>
                  <span className="block text-label text-ink-2">
                    {s.meeting}, {s.room}, {s.rosterSize} students
                  </span>
                </span>
                <Menu.ItemIndicator>
                  <Icon name="check" size={18} />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
