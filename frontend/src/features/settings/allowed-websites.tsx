import {Plus, X} from 'lucide-react';
import {useId, useRef} from 'react';
import {Button} from '@/ui/button';
import {Input} from '@/ui/input';
import {Switch} from '@/ui/switch';
import {websiteOrigin, type WebsiteField} from './website-fields';

interface WebsiteRows {
  fields: WebsiteField[];
  onChange: (fields: WebsiteField[]) => void;
}

export function AllowedWebsites({enabled, toggle, fields, onChange}: WebsiteRows & {
  enabled: boolean;
  toggle: (enabled: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-xs font-medium">Allowed websites</label>
        <Switch id={id} checked={enabled} aria-describedby={id + '-hint'} onClick={() => toggle(!enabled)} />
      </div>
      <p id={id + '-hint'} className="text-xs text-muted">
        {enabled
          ? 'Allow up to 20 HTTPS websites. Omit paths, queries and wildcards.'
          : 'The integration can read any public HTTPS website.'}
      </p>
      {enabled && (
        <WebsiteInputs id={id + '-sites'} describedBy={id + '-hint'} fields={fields} onChange={onChange} normalize={websiteOrigin} limit={20} />
      )}
    </div>
  );
}

export function WebsiteInputs({id, describedBy, fields, onChange, normalize, limit}: WebsiteRows & {
  id: string;
  describedBy?: string;
  normalize: (value: string) => string | null;
  limit: number;
}) {
  const focusId = useRef<number | null>(null);

  function addWebsite() {
    const nextId = Math.max(...fields.map((field) => field.id)) + 1;
    focusId.current = nextId;
    onChange([...fields, {id: nextId, value: ''}]);
  }

  function removeWebsite(index: number) {
    const remaining = fields.filter((_, i) => i !== index);
    if (!remaining.length) remaining.push({id: 0, value: ''});
    focusId.current = remaining[Math.min(index, remaining.length - 1)]!.id;
    onChange(remaining);
  }

  return (
    <div className="space-y-2">
      {fields.map((field, index) => {
        const invalid = !!field.value.trim() && !normalize(field.value);
        const errorId = id + '-error-' + field.id;
        return (
          <div key={field.id} className="space-y-1">
            <div className="flex items-center gap-2">
              <Input
                id={index === 0 ? id : undefined}
                type="url"
                ref={(input) => {
                  if (input && focusId.current === field.id) {
                    focusId.current = null;
                    input.focus();
                  }
                }}
                className="min-w-0 flex-1"
                aria-label={`Website ${index + 1}`}
                aria-invalid={invalid}
                aria-describedby={invalid ? errorId : describedBy}
                placeholder="https://example.com"
                value={field.value}
                onChange={(event) => onChange(fields.map((row) => row === field ? {...row, value: event.target.value} : row))}
              />
              {(fields.length > 1 || field.value) && (
                <Button variant="ghost" size="icon-sm" aria-label={`Remove website ${index + 1}`} onClick={() => removeWebsite(index)}>
                  <X aria-hidden />
                </Button>
              )}
            </div>
            {invalid && <p id={errorId} className="text-xs text-danger">Enter one address without a path, such as https://example.com.</p>}
          </div>
        );
      })}
      <Button size="sm" variant="outline" disabled={fields.length >= limit} onClick={addWebsite}>
        <Plus aria-hidden /> Add website
      </Button>
    </div>
  );
}
