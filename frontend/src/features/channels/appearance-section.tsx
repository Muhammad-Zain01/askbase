import {Palette, Plus, Trash2} from 'lucide-react';
import {useState} from 'react';
import {CHAT_COLORS} from '@/design/themes';
import {useOrganizations} from '@/features/organizations/organization-context';
import {ChatIcon} from '@/features/visitor/chat-surface';
import {colorHex, isPreset, parseColor} from '@/features/visitor/chat-theme';
import {MAX_CHANNEL_NAME, updateChannel, type Channel, type ChannelChanges, type WebChannel, type WidgetChannel} from '@/lib/api';
import {validHeaderUrl, WIDGET_SIZES, type WidgetAppearance} from '@/lib/api/appearance';
import {Button} from '@/ui/button';
import {ColorInput} from '@/ui/color-input';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Slider} from '@/ui/slider';
import {Switch} from '@/ui/switch';
import {AppearancePreview} from './appearance-preview';
import {ChannelSection} from './channel-section';
import {OpenTestPage} from './open-test-page';
import {useSectionSave} from './use-section-save';

type BrowserChannel = WebChannel | WidgetChannel;
/** `color` is a preset or whatever is typed as a custom color, checked before it is previewed or saved. */
type Draft = Omit<WidgetAppearance, 'color'> & {color: string; title: string; welcome: string; autofocus: boolean};

function initial(channel: BrowserChannel): Draft {
  const widget = channel.kind === 'widget';
  return {
    title: widget ? channel.headerTitle ?? '' : channel.title,
    welcome: channel.welcome ?? '',
    autofocus: widget && channel.autofocus,
    header: widget ? 'hidden' : 'plain', color: widget ? 'ink' : 'indigo', icon: 'chat',
    links: [], side: 'right', shape: 'rounded',
    spacing: WIDGET_SIZES.spacing.default, button_radius: WIDGET_SIZES.button_radius.default, panel_radius: WIDGET_SIZES.panel_radius.default,
    ...channel.appearance,
  };
}

const dot = (color: string) => <span className="inline-block size-3 rounded-full" style={{backgroundColor: color}} />;
const colors = [
  ...Object.entries(CHAT_COLORS).map(([value, color]) => ({value, label: value[0]!.toUpperCase() + value.slice(1), icon: dot(color)})),
  {value: 'custom', label: 'Custom', icon: <Palette aria-hidden className="size-3 text-muted" />},
];
const icons = [
  {value: 'chat', label: 'Chat', icon: <ChatIcon icon="chat" />},
  {value: 'support', label: 'Headset', icon: <ChatIcon icon="support" />},
  {value: 'help', label: 'Help', icon: <ChatIcon icon="help" />},
];

export function AppearanceSection({channel, onChanged}: {channel: BrowserChannel; onChanged: (channel: Channel) => void}) {
  const {current} = useOrganizations();
  const save = useSectionSave();
  const [draft, setDraft] = useState<Draft | null>(null);
  const saved = initial(channel);
  const shown = draft ?? saved;
  const {title, welcome, autofocus, side, shape, spacing, button_radius, panel_radius, ...style} = shown;
  const launcher = {side, shape, spacing, button_radius, panel_radius};
  const {color, icon, header, links} = style;
  const preset = isPreset(color);
  const checked = preset ? color : parseColor(color);
  const lastColor = checked ?? channel.appearance?.color ?? 'ink';
  const widget = channel.kind === 'widget';
  const valid = checked !== null && links.every(link => link.label.trim() && validHeaderUrl(link.url.trim()));
  const edit = (patch: Partial<Draft>) => { setDraft({...shown, ...patch}); save.edited(); };
  const name = title.trim().replace(/\s+/g, ' ');
  const appearance = {...style, color: lastColor, links: links.map(link => ({label: link.label.trim().replace(/\s+/g, ' '), url: link.url.trim()}))};
  // Editing just a greeting or focus preference must preserve the original unstyled page.
  const changes: ChannelChanges = {};
  if (name !== saved.title) {
    if (widget) changes.headerTitle = name;
    else changes.title = name;
  }
  if (welcome.trim() !== saved.welcome) changes.welcome = welcome.trim();
  if (widget && autofocus !== saved.autofocus) changes.autofocus = autofocus;
  if ((checked ?? color) !== saved.color || icon !== saved.icon || header !== saved.header
      || Object.entries(launcher).some(([key, value]) => value !== saved[key as keyof typeof launcher]) || JSON.stringify(appearance.links) !== JSON.stringify(saved.links)) {
    changes.appearance = widget ? {...appearance, ...launcher} : appearance;
  }
  const dirty = Object.keys(changes).length > 0;
  const customized = !!(channel.appearance || changes.appearance);

  return (
    <ChannelSection title="Appearance" description="Preview your changes here. Once saved, visitors see them on the next page load."
      actions={
        <div className="flex flex-wrap justify-end gap-2">
          <AppearancePreview name={name || current.name} welcome={welcome.trim()} embedded={widget} appearance={{...appearance, ...launcher}} customized={customized} />
          {channel.kind === 'widget' && <OpenTestPage channel={channel} unsaved={dirty} />}
        </div>
      }
      dirty={dirty} canSave={valid} save={save}
      onSave={() => void save.run(async () => {
        onChanged(await updateChannel(current.id, channel.id, changes));
        setDraft(null);
      })}
      onDiscard={() => { setDraft(null); save.reset(); }}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Accent color">
          {props => <Select {...props} value={preset ? color : 'custom'} options={colors} prefix={dot(colorHex(lastColor))}
            onValueChange={value => edit({color: value === 'custom' ? colorHex(lastColor) : value})} />}
        </Field>
        <Field label="Icon">
          {props => <Select {...props} value={icon} options={icons} prefix={<ChatIcon icon={icon} />}
            onValueChange={value => edit({icon: value as Draft['icon']})} />}
        </Field>
        <Field label="Header">
          {props => <Select {...props} value={header} onValueChange={value => edit({header: value as Draft['header']})}
            options={[{value: 'plain', label: 'White'}, {value: 'solid', label: 'Accent color'}, {value: 'hidden', label: 'Hidden'}]} />}
        </Field>
        {!preset && (
          <Field label="Custom color" info="Text on this color turns white or black, whichever is easier to read." error={checked ? undefined : 'Enter a color such as #1d4ed8.'}>
            {props => <ColorInput {...props} value={color} picked={colorHex(lastColor)} onValueChange={value => edit({color: value})} />}
          </Field>
        )}
      </div>
      <Field label={widget ? 'Widget title' : 'Public title'} optional info="Shown in the header and chat. Leave blank to use your organization name.">
        {props => <Input {...props} placeholder={current.name} value={title} maxLength={MAX_CHANNEL_NAME} onChange={e => edit({title: e.target.value})} />}
      </Field>
      <Field label="Welcome message" optional info="Shown before the first question. Leave blank to greet visitors with the chat title.">
        {props => <Input {...props} maxLength={160} placeholder={`Ask ${name || current.name}`} value={welcome} onChange={e => edit({welcome: e.target.value})} />}
      </Field>
      <HeaderLinks hidden={header === 'hidden'} links={links} onChange={next => edit({links: next})} />
      {widget && (
        <div className="space-y-4 rounded-xl bg-background p-4">
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Field label="Button position">
              {props => <Select {...props} value={side} onValueChange={value => edit({side: value as Draft['side']})}
                options={[{value: 'left', label: 'Bottom left'}, {value: 'right', label: 'Bottom right'}]} />}
            </Field>
            <Field label="Distance from corner" info="Phones use a smaller distance, so the chat keeps its width.">
              {props => <Slider {...props} max={WIDGET_SIZES.spacing.max} value={spacing} text={`${spacing} px`} onValueChange={value => edit({spacing: value})} />}
            </Field>
            <Field label="Button shape">
              {props => <Select {...props} value={shape} onValueChange={value => edit({shape: value as Draft['shape']})}
                options={[{value: 'rounded', label: 'Rounded square'}, {value: 'circle', label: 'Circle'}]} />}
            </Field>
            <Field label="Button roundness">
              {props => <Slider {...props} max={WIDGET_SIZES.button_radius.max} disabled={shape === 'circle'}
                value={shape === 'circle' ? WIDGET_SIZES.button_radius.max : button_radius}
                text={shape === 'circle' ? 'Circle' : `${button_radius} px`} onValueChange={value => edit({button_radius: value})} />}
            </Field>
            <Field label="Chat box roundness">
              {props => <Slider {...props} max={WIDGET_SIZES.panel_radius.max} value={panel_radius} text={`${panel_radius} px`} onValueChange={value => edit({panel_radius: value})} />}
            </Field>
          </div>
          <label className="flex items-center justify-between gap-4 text-sm">Focus the question box on first open
            <Switch checked={autofocus} onClick={() => edit({autofocus: !autofocus})} />
          </label>
        </div>
      )}
    </ChannelSection>
  );
}

type Links = Draft['links'];

function HeaderLinks({hidden, links, onChange}: {hidden: boolean; links: Links; onChange: (links: Links) => void}) {
  const update = (index: number, change: Partial<Links[number]>) =>
    onChange(links.map((link, i) => i === index ? {...link, ...change} : link));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-medium">Header links</h4>
          <p className="text-xs text-muted">{hidden ? 'Choose a visible header to show links.' : 'Up to two public HTTPS links.'}</p>
        </div>
        {links.length < 2 && <Button variant="outline" size="sm" disabled={hidden} onClick={() => onChange([...links, {label: '', url: ''}])}>
          <Plus aria-hidden />Add link
        </Button>}
      </div>
      {links.map(({label, url}, i) => (
        <div key={i} className="grid items-start gap-3 sm:grid-cols-[1fr_2fr_auto]">
          <Field label={`Link ${i + 1} label`} error={!label.trim() ? 'Enter a label.' : undefined}>
            {props => <Input {...props} placeholder="Help center" maxLength={32} value={label} onChange={e => update(i, {label: e.target.value})} />}
          </Field>
          <Field label={`Link ${i + 1} URL`} error={!validHeaderUrl(url.trim()) ? 'Enter a full HTTPS link without credentials or spaces.' : undefined}>
            {props => <Input {...props} inputMode="url" autoCapitalize="none" placeholder="https://example.org/help" maxLength={1024} value={url} onChange={e => update(i, {url: e.target.value})} />}
          </Field>
          <Button variant="ghost" className="justify-self-end sm:mt-7" size="icon" aria-label={`Remove link ${i + 1}`} onClick={() => onChange(links.filter((_, n) => n !== i))}>
            <Trash2 aria-hidden />
          </Button>
        </div>
      ))}
    </div>
  );
}
