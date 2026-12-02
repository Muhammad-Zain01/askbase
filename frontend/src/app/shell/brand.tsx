import {APP_NAME, APP_TAGLINE} from '../app-info';

// The AskBase mark: a speech bubble (ask) over stacked layers (your knowledge base), drawn on a 1024-unit grid.
// public/favicon.svg and public/logo.svg are the same drawing in fixed colours; change all three together.
const BUBBLE = 'M290 257H737C800 257 847 308 847 370V385C847 450 802 501 743 501H342L232 575C219 584 206 575 211 561L235 492C200 473 176 432 176 385V370C176 308 227 257 290 257Z';
const MIDDLE_LAYER = 'M328 554H718C745 554 766 546 783 533C805 543 818 564 818 587C818 603 813 615 804 627C790 647 770 659 746 659H300C262 659 228 640 212 614C211 611 213 610 216 611C225 612 233 610 241 605Z';
const BOTTOM_LAYER = 'M259 688C272 693 286 695 301 695H723C737 695 751 692 764 688C771 697 774 707 774 718C774 756 743 787 705 787H319C280 787 249 756 249 718C249 707 252 697 259 688Z';

/** The logo mark, in the theme's primary colour. */
export function BrandMark({size = 26}: {size?: number}) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden className="shrink-0">
      <rect width="1024" height="1024" rx="164" fill="var(--primary)" />
      <path d={BUBBLE + MIDDLE_LAYER + BOTTOM_LAYER} fill="var(--primary-text)" />
    </svg>
  );
}

/** The mark with the app's name and tagline, for the top of the sidebar. */
export function BrandLockup() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark size={28} />
      {/* Line heights are set on each line: the text-* sizes bring their own, which would override one on the wrapper. */}
      <div className="min-w-0">
        <p className="font-heading text-base/5 font-semibold tracking-[-0.02em]">{APP_NAME}</p>
        <p className="truncate text-2xs/3.5 text-muted">{APP_TAGLINE}</p>
      </div>
    </div>
  );
}
