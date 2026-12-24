const FIELDS: Record<string, string> = {name: 'Name', title: 'Title', email: 'Email', domain: 'Domain', stage: 'Stage', status: 'Status', dueDate: 'Due', created: 'Created'};

/** What tells a person which record of a connected app this is. */
export function RecordFields({record, className}: {record: Record<string, string | number>; className?: string}) {
  return (
    <dl className={'grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm ' + (className ?? '')}>
      {Object.entries(record).map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-muted">{FIELDS[key] ?? key}</dt>
          <dd className="wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
