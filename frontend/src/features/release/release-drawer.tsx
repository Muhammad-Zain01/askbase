import {ExternalLink} from 'lucide-react';
import {CopyField} from '@/features/channels/copy-field';
import {AnswerText} from '@/features/chat/answer-text';
import type {Update} from '@/lib/api/release';
import {formatDate} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Sheet, SheetClose, SheetContent} from '@/ui/sheet';

/** What a newer release brings and how to install it. AskBase never updates itself: that needs the server's shell. */
export function ReleaseDrawer({current, update, open, onOpenChange}: {current: string; update: Update; open: boolean; onOpenChange: (open: boolean) => void}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title={<span className="flex items-center gap-2">What’s new in v{update.version} <Badge tone="primary">New</Badge></span>}
        description={`Released ${formatDate(update.publishedAt)}. You’re on v${current}.`}
        bodyClassName="p-0"
        footer={
          <>
            <a href={update.url} target="_blank" rel="noreferrer" className="focus-ring text-link mr-auto inline-flex items-center gap-1.5 rounded-sm text-sm">
              View on GitHub <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <SheetClose asChild><Button variant="outline">Close</Button></SheetClose>
          </>
        }
      >
        <div className="border-b border-border bg-surface-alt p-(--pad)">
          <CopyField label="Update command" value="./setup.sh update"
            hint="Run it in the AskBase folder on your server. It backs up your data first. The app is briefly offline while it updates." />
        </div>
        <div className="p-(--pad) text-sm">
          {update.notes ? <AnswerText content={update.notes} /> : <p className="text-muted">Read the notes for this release on GitHub.</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
}
