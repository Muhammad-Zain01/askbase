export function Reference({rows}: {rows: Record<string, string>}) {
  return (
    <dl className="divide-y divide-border border-y border-border text-sm lg:grid lg:grid-cols-[auto_1fr] lg:gap-x-6">
      {Object.entries(rows).map(([name, description]) => (
        <div key={name} className="flex flex-col gap-1 py-3 lg:col-span-2 lg:grid lg:grid-cols-subgrid lg:gap-x-6">
          <dt className="font-mono text-xs leading-6 font-medium text-primary lg:min-w-16">{name}</dt>
          <dd className="leading-6">{description}</dd>
        </div>
      ))}
    </dl>
  );
}
