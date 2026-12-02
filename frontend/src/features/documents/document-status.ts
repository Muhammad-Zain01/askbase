import type {AttemptStatus, DocumentStatus} from '@/lib/api';
import type {BadgeTone} from '@/ui/badge';

export const DOCUMENT_STATUS: Record<DocumentStatus, {label: string; tone: BadgeTone}> = {
  pending: {label: 'Pending', tone: 'neutral'},
  processing: {label: 'Processing', tone: 'primary'},
  ready: {label: 'Ready', tone: 'success'},
  failed: {label: 'Failed', tone: 'danger'},
};

export const ATTEMPT_STATUS: Record<AttemptStatus, {label: string; tone: BadgeTone}> = {
  processing: {label: 'Processing', tone: 'primary'},
  succeeded: {label: 'Succeeded', tone: 'success'},
  failed: {label: 'Failed', tone: 'danger'},
};
