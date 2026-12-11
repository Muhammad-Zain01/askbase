import {Sparkles} from 'lucide-react';

export function AssistantAvatar() {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary" aria-hidden>
      <Sparkles className="size-3.5" />
    </span>
  );
}

export function UserMessageBubble({content}: {content: string}) {
  return (
    <p className="max-w-[85%] whitespace-pre-wrap wrap-anywhere rounded-lg rounded-br-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-text">
      {content}
    </p>
  );
}
