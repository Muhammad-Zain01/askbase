import {Eye, X} from 'lucide-react';
import {useState} from 'react';
import {Composer} from '@/features/chat/composer';
import {chatTheme} from '@/features/visitor/chat-theme';
import {ChatIcon, ChatSurface} from '@/features/visitor/chat-surface';
import {ChatWelcome} from '@/features/visitor/visitor-chat';
import type {WidgetAppearance} from '@/lib/api/appearance';
import {cn} from '@/lib/cn';
import {Button} from '@/ui/button';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {useAssistant} from './use-assistant';

interface PreviewProps {
  embedded: boolean;
  name: string;
  welcome: string;
  appearance: WidgetAppearance;
  customized: boolean;
}

export function AppearancePreview(props: PreviewProps) {
  return (
    <Sheet>
      <SheetTrigger asChild><Button variant="outline" size="sm"><Eye aria-hidden />Preview</Button></SheetTrigger>
      <SheetContent title={props.embedded ? 'Widget preview' : 'Web chat preview'}
        description="Includes unsaved changes. Links and messaging are inactive."
        className={props.embedded ? undefined : 'w-[min(58rem,100%)]'}
        bodyClassName={cn('bg-background flex flex-col', props.embedded && 'p-0')}
        footer={<SheetClose asChild><Button variant="outline">Back to editing</Button></SheetClose>}>
        <PreviewBody {...props} />
      </SheetContent>
    </Sheet>
  );
}

/** No visitor session, presence lease, model request or saved exchange. */
function PreviewBody({name, welcome, appearance, embedded, customized}: PreviewProps) {
  const [opened, setOpened] = useState(true);
  const assistant = useAssistant();
  const side = appearance.side === 'left' ? 'self-start' : 'self-end';
  const style = customized ? appearance : undefined;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" style={embedded ? {padding: appearance.spacing} : undefined}>
      {assistant.error && <p role="alert" className="text-xs text-danger">Could not load the source visibility setting.</p>}
      {opened && (
        <div className={cn('min-h-64 w-full flex-1 overflow-hidden rounded-sm border border-border bg-surface shadow-xs',
          embedded && 'mt-auto max-h-[560px] max-w-[390px]', embedded && side)}
          style={embedded ? {borderRadius: appearance.panel_radius} : undefined}>
          <ChatSurface preview name={name} embedded={embedded} appearance={style}>
            <div className="flex h-full flex-col">
              <div className="flex min-h-0 flex-1 overflow-y-auto px-4 py-5">
                {assistant.data && <ChatWelcome name={name} welcome={welcome} icon={style?.icon} showSources={assistant.data.showSources} />}
                {assistant.loading && <span role="status" className="m-auto text-xs text-muted">Loading preview…</span>}
              </div>
              <div className="mx-auto w-full max-w-[752px] px-4 pt-2 pb-3">
                <Composer disabled pending={false} value="" onChange={() => {}} onSubmit={() => {}} onStop={() => {}} />
              </div>
            </div>
          </ChatSurface>
        </div>
      )}
      {embedded && (
        <Button aria-label={opened ? 'Close chat' : 'Open chat'} aria-expanded={opened} onClick={() => setOpened(!opened)}
          style={{...chatTheme(appearance.color), borderRadius: appearance.shape === 'circle' ? '50%' : appearance.button_radius}} size="icon"
          className={cn('size-10 [&_svg]:size-[18px]', side, !opened && 'mt-auto')}>
          {opened ? <X aria-hidden /> : <ChatIcon icon={appearance.icon} />}
        </Button>
      )}
    </div>
  );
}
