import {clsx, type ClassValue} from 'clsx';
import {twMerge} from 'tailwind-merge';

/** Joins class names and settles Tailwind conflicts: cn('p-2', big && 'p-4') -> 'p-4'. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
