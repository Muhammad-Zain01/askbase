import type {ReactNode} from 'react';
import {useLocation, useNavigate} from 'react-router';
import {TabPanel, Tabs, type TabItem} from '@/ui/tabs';

/** Keep the selected tab in the URL so links and browser navigation open the right settings. */
export function SettingsTabs<T extends string>({
  id,
  label,
  items,
  children,
}: {
  id: string;
  label: string;
  items: TabItem<T>[];
  children: (section: T) => ReactNode;
}) {
  const {hash, search, state} = useLocation();
  const navigate = useNavigate();
  const first = items[0]!.value;
  const section = items.find((item) => hash === '#' + item.value)?.value ?? first;
  return (
    <>
      <Tabs
        id={id}
        aria-label={label}
        items={items}
        value={section}
        className="max-sm:gap-2 max-sm:*:text-xs max-[24rem]:*:text-2xs max-[24rem]:*:px-0"
        onValueChange={(next) => {
          if (next !== section) void navigate({search, hash: next === first ? '' : '#' + next}, {preventScrollReset: true, state});
        }}
      />
      <TabPanel id={id} value={section}>
        {children(section)}
      </TabPanel>
    </>
  );
}
