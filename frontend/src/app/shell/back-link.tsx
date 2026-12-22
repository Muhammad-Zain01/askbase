import {ArrowLeft} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link, type To} from 'react-router';
import {cn} from '@/lib/cn';
import {buttonVariants} from '@/ui/button-variants';

/** The way back to a list, above the title of a page opened from it. Its arrow lines up with the page's left edge. */
export function BackLink({to, children}: {to: To; children: ReactNode}) {
  return (
    <Link to={to} className={cn(buttonVariants({variant: 'ghost', size: 'sm'}), '-mb-2 -ml-2.5 w-fit')}>
      <ArrowLeft aria-hidden /> {children}
    </Link>
  );
}
