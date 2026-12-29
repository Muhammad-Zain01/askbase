# AskBase design system

How every screen of AskBase looks and why. Every page follows it, signed in or not. Use this document
for each page that is added or changed, and change it together with the code when a rule changes.

Colours, corners and fonts live in [`themes.ts`](../frontend/src/design/themes.ts). Shadows, gradients and the table live
in [`index.css`](../frontend/src/index.css). Components live in [`src/ui`](../frontend/src/ui).

## Principles

1. **Layers, not lines.** A darker desk, grey panels on it, white tiles on the panels. The change of colour separates
   things, so a tile needs no border and no rule under its title.
2. **Little text.** A title, a number, a short label. Background explanations go in an `InfoTip`, exact values in a
   tooltip or a drawer. Never repeat a number in words.
3. **One thing leads.** One coloured tile and one primary button on a page. Everything else is quiet.
4. **Round.** Buttons, filters, search and icon tiles are fully round. Tiles and panels have large corners.
5. **Colour means something.** Indigo is for actions, focus and the current choice. Green, amber and red are for status
   only.

No illustrations, no emoji, no oversized type.

## Layers

| Layer | Class | Corner | Used for |
| --- | --- | --- | --- |
| Desk | `bg-desk` | none | Behind everything |
| Panel | `bg-background` | `rounded-2xl` | Sidebar, top bar, page |
| Tile | `bg-surface` | `rounded-xl` | `Tile`, `FactTile`, `Stat` |
| Inset | `bg-background` on a tile or drawer | `rounded-xl` or `rounded-lg` | A group of fields, the file box, a quoted value |
| Drawer | `bg-surface` | `rounded-2xl` | `SheetContent`, `ConfirmSheet` |

Depth comes from the layers. Only filled keys, text fields, selects, menus and drawers have a shadow, and they bring it
themselves (`bevel`, `bevel-neutral`, `recessed`, `shadow-pop`). Never copy one into a page.

## Colour

| Name | Value | Used for |
| --- | --- | --- |
| `primary` | `#4f46e5` | Main key, focus, current choice, links, icons in round tiles |
| `desk` | `#e8eaef` | Desk |
| `background` | `#f6f7f9` | Panels and insets |
| `surface` | `#ffffff` | Tiles, drawers, menus |
| `border` | `#e7e8ec` | Hairlines between rows |
| `text` / `text-muted` | `#14151a` / `#6b6f7b` | Text and quiet text |
| `night` | `#0f0d2b` | Dark tiles |
| `success`, `warning`, `danger` | `#15803d`, `#a16207`, `#d92d3f` | Status, always with a word beside it |

Tints are `primary/8` at rest and `primary/12` or `primary/15` on hover. No hex values in components. Vendor marks and the
visitor chat's own accent are the only exceptions.

**Gradients** come from three utilities, never from a component:

- `glow-card`: the one leading tile of a page.
- `glow-key`: primary buttons and the chosen pill of `Segmented`.
- `glow-night` with `bg-night`: dark tiles.

## Type

Geist for everything, Geist Mono for ids, keys, code and model names. File names and web addresses are ordinary text.

| Class | Size | Used for |
| --- | --- | --- |
| `text-3xl` | 32px | The number of a stat |
| `text-2xl` | 28px | Page title (`PageHeader`) |
| `text-lg` | 17px | The value of a `FactTile` |
| `text-base` | 15px | Tile and drawer titles |
| `text-sm` | 14px | Body, table rows, fields, buttons |
| `text-xs` | 13px | Column names, small buttons, metadata |
| `text-2xs` | 12px | Second line of a row, badges, counts |

Titles are `font-semibold tracking-tight`, names in a row `font-medium`. Figures use `tabular-nums`. No arbitrary sizes.

## Spacing and corners

- Between tiles: `gap-2.5 md:gap-3.5`. `ScrollPage` sets the gap between blocks.
- Inside a tile: `--pad`, 14px on phones and 18px from `md`. Drawers use 20px.
- Between an icon tile and its text: `gap-3`.
- Corners: `sm` 6px, `md` 8px (menu items), `lg` 12px (fields, highlighted rows, alerts, menus), `xl` 16px (tiles), `2xl` 20px
  (panels and drawers), `full` for buttons, filters, icon tiles, badges and bars. No arbitrary corners. The checkbox's 5px is
  the one exception.

## Icons

Lucide, 18px in a 36px `RoundIcon` (`bg-primary/8 text-primary`), 16px in buttons and menus. On the leading tile the circle is
`bg-white/16`. Use one where it tells kinds apart (a file or a website) or names a tile. Leave out arrows and decoration.
Channels use `ChannelIcon` and connected
apps `AppLogo`: the same 36px circle with the vendor's own mark, never tinted.

## Buttons and filters

| Variant | Look | Used for |
| --- | --- | --- |
| `primary` | Filled pill | The one main action of a page or drawer |
| `outline` | Outlined pill or circle | Every other visible action |
| `ghost` | Text or icon only | Actions in rows and toolbars |
| `soft` | Tinted pill | A second action that must stand out |
| `destructive` | Red pill | Only in a confirmation |

36px high, `sm` 32px in tiles and toolbars, `xs` 28px in rows. An icon-only button has an `aria-label`.

`Segmented` picks one of two to four choices: a grey pill with the choice filled. Give it `mark` for a brand's logo and `count` to show how many each
holds. Directly on a grey panel add `bg-surface`. In a toolbar use `SearchInput` and `Select pill`. Form fields keep
`rounded-lg`. Tabs of a page are pills on the panel, the open one white.
The current page in the sidebar is a `primary/12` pill with its name and icon in `primary`. Always use `ui/checkbox.tsx`, `ui/select.tsx` and `ui/menu.tsx`, never native ones.

## Tiles

- `Tile` with `TileHeader`: a title, an optional `count`, `info` and actions on the right, which go below the title on a phone.
  No rule below it.
- `TileToolbar`: search and filters at the top of a tile, instead of a title that the page already gives.
- `TileList` with `TileRow`: rows that are not a table, such as tools. `opens` when a link covers the row.
- A list of things a person switches or opens, such as tools, is a grid of cards with the switch beside the icon, so the control is
  never far from the name. A `⋯` menu beside it removes what a person added. A link that covers the whole card goes under both
  (`isolate` on the card, `z-1` on the controls), or it takes their clicks. Rows inside a page go in tiles side by side for the same reason.
- Show what is chosen, and keep the rest behind an **Add** button that opens a drawer, instead of a long list of empty checkboxes.
- `Connected` or `On` for everything says nothing. Give a badge only to what needs attention.
- `TileFooter`: the last line of a form, a quiet note at the left and its buttons at the right.
- A page with several forms shows **Save changes** in a tile only once something in it changed.
- A tile with one field takes its title from the label of that field (`ChannelSection single`). Never show the same word twice.
- `Stat`: a number of the period with its trend, on the Dashboard. The line runs from edge to edge.
- `Accordion` with `AccordionItem` (`ui/accordion.tsx`): long texts as rows that open one by one, such as passages and tool results. Open the
  first one, or the only one.
- `FactTile`: one fact about the thing a page shows. Two to four in a `FactGrid`, `lead` on at most one. `note` is one quiet line below the value
  and `action` a small control that changes it.
- Lay tiles out with container queries: the sidebar changes their width.

## Tables

`Table` from `ui/table.tsx` is the only table. It sits in a `TileTable` at the bottom of a tile.

- Column names sit in a grey bar, 36px high, in quiet text. Rows are 60px with a hairline between them that is as wide as the text. The
  bar and the highlight of a row have the same corners. No outer border, no stripes.
- The first cell leads: a `RoundIcon` when rows differ in kind or have a number, the name in `font-medium`, and one quiet line under it for the
  type or address. Do not give those their own columns.
- Status is a `Badge` with `dot`. Numbers are right-aligned. Show at most three tools as `Badge`s in a cell, then `+2`.
- Say when with `TimeAgo` ("2 h ago", the exact time on hover). Use the exact time where people compare moments, such as sign-ins and jobs.
- A row that opens something is highlighted as one rounded block on hover and focus (`onClick`, or `opens` when a control
  inside covers it). The name is a real button or link with `coversRow`, so it works from the keyboard.
- Row actions go last: a `…` menu, or at most two ghost icons.
- Filters and search go in the tile above the column names, on one line, without a title when the page title already says it.
- Use `stack` so a row becomes a small record on a phone. Give a value `data-label` when it is unclear without its column.

## Drawers and confirmations

`SheetContent` is the only drawer: a white rounded panel at the right with a gap on every side, 8px on phones and 12px from
`md`.

- 544px wide. Pass a width class such as `w-160` for more. It never reaches the edges, also when a page preview fills the
  screen.
- The title and one short line at the top without a rule, the body scrolls, and the actions stay at the bottom right: `outline`
  first, then `primary`.
- Lists inside are plain rows with a hairline. Groups of fields are insets. No boxes in boxes.
- A first choice uses `SheetChoice`: an icon, a name and a few words, without an arrow. Short ones go in two columns under group
  names.
- A form of several steps shows `StepProgress` and a **Back** button. Do not let it close while saving.
- The phone menu is the same panel on the left.

`ConfirmSheet` asks before something is removed, disconnected or turned off: a small panel in the middle, Cancel focused
first, failures shown in it.

## Charts

- Bars use `bar-soft`, the chosen bar `primary`, incomplete days `hatch`. Trend lines are 2px in `primary`, white on the leading
  tile.
- One series needs no legend. Values show in a tooltip on hover, focus and touch, and the chart can be read with arrow keys.
- A missing day is not a zero. Leave it empty or hatched.

## States

- **Empty:** `EmptyState` with a round icon, a title, one line and at most one button.
- **Loading:** `Skeleton` with the shape of what comes. Keep old data on screen while refreshing.
- **Error:** `Alert` in the tile it belongs to, with **Try again**.
- **Help:** `info` holds background reading only. Limits, warnings and errors stay visible.
- Motion is short and respects reduced motion.

## Words

Sentence case. Name the thing, not the mechanism: "Add source", "Some pages failed". Buttons start with a verb. No full stop
after a title, a label or a button. Say each thing once on a page.

## A page, step by step

1. `ScrollPage`, then `PageHeader` with the title, `info` and actions. Add `BackLink` on a page opened from a list.
2. Optional: a row of up to four `Stat` or `FactTile`, one of them leading.
3. Tiles with the content.
4. Details and forms in a drawer, dangerous questions in a `ConfirmSheet`.
5. Look at it at 1360, 900 and 390 pixels wide, with no data, long names and an error.

```tsx
<ScrollPage>
  <PageHeader title="Knowledge" info="…" actions={<Button>Add source</Button>} />
  <Tile>
    <TileHeader title="Pages" count={8} />
    <TileTable><Table stack aria-label="Pages">…</Table></TileTable>
  </Tile>
</ScrollPage>
```

## Outside the workspace

Signing in, first-run setup and a new organization use `AuthLayout` and `SetupLayout`: one grey panel on the desk with white
tiles in the middle. The hosted assistant and the widget are the visitor chat with its own accent, and do not follow this
document.
