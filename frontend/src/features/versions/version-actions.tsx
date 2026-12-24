import type {ReactNode} from 'react';
import {Copy, Pencil, Trash2} from 'lucide-react';
import type {Version} from '@/lib/api/versions';
import {Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger} from '@/ui/menu';

/** What can be done with a version, in the table and on its page. `only` is true for the last version left. */
export function VersionActions({version, only, onRename, onSave, onDelete, children}: {
  version: Version;
  only: boolean;
  onRename?: (version: Version) => void;
  onSave?: (version: Version) => void;
  onDelete?: (version: Version) => void;
  /** The button that opens the menu. */
  children: ReactNode;
}) {
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align="end">
        {onRename ? <MenuItem onSelect={() => onRename(version)}><Pencil aria-hidden /> Rename</MenuItem> : null}
        {onSave ? <MenuItem onSelect={() => onSave(version)}><Copy aria-hidden /> Save as new version</MenuItem> : null}
        {onDelete ? (
          <>
            <MenuSeparator />
            <MenuItem tone="danger" disabled={version.inUse || only} onSelect={() => onDelete(version)}>
              <Trash2 aria-hidden /> Delete version
            </MenuItem>
            {version.inUse ? <MenuLabel className="max-w-56 whitespace-normal font-normal">In use by a channel or a running evaluation. Change the channel's version first.</MenuLabel> : null}
            {!version.inUse && only ? <MenuLabel className="max-w-56 whitespace-normal font-normal">Keep at least one version.</MenuLabel> : null}
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}
