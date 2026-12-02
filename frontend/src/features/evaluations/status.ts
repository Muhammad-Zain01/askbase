import type {EvalRun, ReviewStatus} from '@/lib/api/evaluations';
import type {BadgeTone} from '@/ui/badge';
import {RUN_STATUS_LABEL} from './report';

type Label = {label: string; tone: BadgeTone};

export const RUN_STATUS: Record<EvalRun['status'], Label> = {
  queued: {label: RUN_STATUS_LABEL.queued, tone: 'neutral'},
  running: {label: RUN_STATUS_LABEL.running, tone: 'primary'},
  completed: {label: RUN_STATUS_LABEL.completed, tone: 'success'},
  completed_with_errors: {label: RUN_STATUS_LABEL.completed_with_errors, tone: 'warning'},
  failed: {label: RUN_STATUS_LABEL.failed, tone: 'danger'},
};

export const REVIEW_STATUS: Record<ReviewStatus, Label> = {
  pending: {label: 'To review', tone: 'neutral'},
  approved: {label: 'Approved', tone: 'success'},
  rejected: {label: 'Rejected', tone: 'outline'},
};
