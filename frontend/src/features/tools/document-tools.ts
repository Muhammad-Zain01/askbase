import {HardDrive, NotebookText, type LucideIcon} from 'lucide-react';
import type {DocumentToolId} from '@/lib/api/document-tools';

export const documentTools: Record<DocumentToolId, {icon: LucideIcon; detail: string}> = {
  notion: {icon: NotebookText, detail: 'Find and read the Notion pages you share with it.'},
  google_drive: {icon: HardDrive, detail: 'Find and read Docs, Sheets, Slides, PDF and Office files you share with it.'},
};
