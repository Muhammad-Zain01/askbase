import {BookOpen, Globe, Plug} from 'lucide-react';
import {AppLogo} from '@/features/integrations/app-logo';
import {APPS} from '@/features/integrations/apps';
import {RoundIcon} from '@/ui/round-icon';

/** The mark of where a tool comes from: the app's logo, or an icon for AskBase's own and Custom ones. */
export function ToolSource({group}: {group: string}) {
  const app = APPS.find(({name}) => name === group);
  if (app) return <AppLogo app={app} />;
  return <RoundIcon>{group === 'Built-in' ? <BookOpen /> : group === 'Custom' ? <Plug /> : <Globe />}</RoundIcon>;
}
