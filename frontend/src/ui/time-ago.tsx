import {formatDateTime, formatRelative} from '@/lib/format';

/** When something happened, in the words of a table: "2 h ago". The exact time shows on hover. */
export const TimeAgo = ({at}: {at: string}) => <time dateTime={at} title={formatDateTime(at)}>{formatRelative(at)}</time>;
