const PROVIDERS = {
  contextdev: {name: 'Context.dev', account: 'https://www.context.dev/dashboard', pricing: 'https://www.context.dev/pricing'},
  firecrawl: {name: 'Firecrawl', account: 'https://www.firecrawl.dev/app/api-keys', pricing: 'https://www.firecrawl.dev/pricing'},
};

export function WebSetup({selected}: {selected?: string}) {
  const provider = selected === 'contextdev' || selected === 'firecrawl' ? PROVIDERS[selected] : undefined;
  return (
    <div className="space-y-2 text-xs text-muted">
      <p>Both services can find and read public pages. Start with one your organization already uses.
        For news restricted to more than three websites, choose Firecrawl. Compare prices for{' '}
        <a className="text-link" href={PROVIDERS.firecrawl.pricing} target="_blank" rel="noreferrer">Firecrawl</a> and{' '}
        <a className="text-link" href={PROVIDERS.contextdev.pricing} target="_blank" rel="noreferrer">Context.dev</a>.
      </p>
      {provider && (
        <ol className="list-decimal space-y-1 pl-4">
          <li>Sign in to the <a className="text-link" href={provider.account} target="_blank" rel="noreferrer">{provider.name} dashboard</a>. Create or copy an API key for your organization.</li>
          <li>Paste it below and save the connection. Test Page reading with a public URL you allow.</li>
          <li>Continue to capabilities, choose what the assistant may do and save your choices.</li>
        </ol>
      )}
    </div>
  );
}
