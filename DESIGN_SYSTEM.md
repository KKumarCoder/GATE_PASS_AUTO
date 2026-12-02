# SRPS Smart Gate Pass — Design System (`DESIGN_SYSTEM.md`)

**Design Philosophy:** *Colourful. Minimal. Intelligent.*  
**Balance Rule:** **70%** Clean neutral surfaces · **20%** Semantic pastel tints · **10%** Vivid accent highlights.

---

## 1. Semantic Colour Palette (Master Prompt Standard)

| Role | Token | Hex | Light Mode Pastel Surface | Light Text on Pastel | Dark Mode Pastel Surface | Dark Text / Icon Accent | Semantic Meaning |
|---|---|---|---|---|---|---|---|
| **Primary Blue** | `--srps-blue` | `#2875E8` | `#EAF2FE` | `#1653B8` | `rgba(40, 117, 232, 0.18)` | `#6DA6FF` | Primary nav, active states, create/primary CTAs, total passes |
| **Yellow** | `--srps-yellow` | `#F5B91B` | `#FEF6DC` | `#8F6500` | `rgba(245, 185, 27, 0.16)` | `#FFD154` | Highlights, birthday wishes, reminders, attention states |
| **Green** | `--srps-green` | `#19A66A` | `#E6F7F0` | `#0F7047` | `rgba(25, 166, 106, 0.18)` | `#4ADE9F` | Approved requests, returned students, active/valid passes, success |
| **Orange** | `--srps-orange` | `#F28A24` | `#FEF1E3` | `#9E4E06` | `rgba(242, 138, 36, 0.18)` | `#FFA952` | Pending approvals, students outside, visitors awaiting exit, waiting states |
| **Red** | `--srps-red` | `#E84C55` | `#FDEAEB` | `#B0222B` | `rgba(232, 76, 85, 0.18)` | `#FF7A82` | Rejected requests, emergency passes, overdue alerts, destructive actions |
| **Pink** | `--srps-pink` | `#E66BA6` | `#FCEBF3` | `#A12B64` | `rgba(230, 107, 166, 0.18)` | `#FF96C7` | Celebrations, special categories, staff directory secondary highlights |
| **Purple** | `--srps-purple` | `#8756E8` | `#F2ECFD` | `#5B2DB8` | `rgba(135, 86, 232, 0.18)` | `#B594FF` | Reports, analytics, users/roles administration tools |
| **Teal** | `--srps-teal` | `#18A6A6` | `#E5F7F7` | `#0D6E6E` | `rgba(24, 166, 166, 0.18)` | `#4AD8D8` | Guard station, QR scanner, bus transport, campus gate security |

---

## 2. Theme Modes (Light / Dark / System)

- **Persistence:** `localStorage['srps-theme']` (`'light' | 'dark' | 'system'`, default `'system'`).
- **Zero-Flash Boot:** Inline synchronous `<script>` in `client/index.html` resolves `'system'` via `matchMedia('(prefers-color-scheme: dark)')` and sets `<html data-theme="light|dark" data-theme-mode="...">` before first CSS paint.

### Neutral Surface Tokens

| Token | Light Mode | Dark Mode (Deep Navy) | Usage |
|---|---|---|---|
| `--srps-bg` | `#F4F7FB` | `#0C1425` | App canvas background |
| `--srps-surface` | `#FFFFFF` | `#131E34` | Cards, tables, sidebar, modals, inputs |
| `--srps-surface-alt` | `#F8FAFD` | `#192742` | Table headers, filter wells, secondary boxes |
| `--srps-surface-hover` | `#EFF4FB` | `#203152` | Row & item hover states |
| `--srps-border` | `#E3EAF4` | `#243452` | Hairline borders & dividers |
| `--srps-border-strong` | `#CBD6E6` | `#32466B` | Focus/input outlines |
| `--srps-ink` | `#13233E` | `#F1F5FF` | Primary headings & high-contrast text |
| `--srps-ink-secondary` | `#394C68` | `#C7D3E8` | Table cell body text & secondary labels |
| `--srps-muted` | `#64748B` | `#8EA3C4` | Helper text, subtitles, metadata |

---

## 3. Typography, Spacing & Elevation

- **Font Stack:** `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` (Tabular numbers enabled for stats & pass numbers).
- **Radii:**
  - `--srps-radius-sm: 8px` (badges, compact inputs)
  - `--srps-radius-md: 12px` (buttons, form inputs, icon tiles)
  - `--srps-radius-lg: 16px` (stat cards, panel containers, mobile cards)
  - `--srps-radius-xl: 20px` (hero banners, desktop modals, drawers)
- **Shadows (Light):** Soft ambient depth (`0 4px 16px rgba(15, 29, 54, 0.05), 0 1px 3px rgba(15, 29, 54, 0.04)`).
- **Shadows (Dark):** Crisp border contrast (`1px solid var(--srps-border)`) + deep elevation (`0 10px 28px rgba(4, 9, 20, 0.45)`).

---

## 4. Iconography & Accessibility Rules

1. **Consistent Library:** `lucide-react` (`strokeWidth={2}` default, `16px–20px` inside buttons/nav, `22px–24px` in hero/FAB).
2. **Icon Buttons:** Every icon-only button MUST set both `aria-label` (screen readers) and `title` (native tooltip).
3. **Never Colour Alone:** Every status indicator (`Badge`), KPI stat dot, or alert banner combines a recognizable **icon or indicator + text label** (WCAG 2.1 Level AA).
4. **Reduced Motion:** Respect `@media (prefers-reduced-motion: reduce)` across Framer Motion (`useReducedMotion`) and CSS transitions.
5. **Touch Targets:** Minimum `40px` interactive height on desktop forms and `44px` on tablet/mobile buttons & bottom navigation.

---

## 5. Responsive Breakpoints & Adaptive Patterns

- **Mobile (`320px–767px`):**
  - App-like compact topbar (logo, notification bell, theme toggle, search trigger, profile menu)
  - Bottom Navigation (`Home`, `Gate Pass`, centre floating `+` FAB, `Students`/`Campus`, `More`)
  - Slide-in navigation drawer via `More` / menu button
  - Mobile Card Views (`.mobile-card-list`) replacing wide horizontal tables cleanly
  - Bottom-sheet modals on phones (`align-items: flex-end`, rounded top corners, max-height `90dvh`)
  - Single-column forms & sticky/full-width primary actions
- **Tablet (`768px–1023px`):**
  - Collapsible sidebar (`72px` icon rail <-> `244px` expanded)
  - Compact top header with global search & controls
  - 2-column KPI & chart grids
- **Desktop (`1024px+` & Large `1440px+`):**
  - Persistent grouped colourful sidebar (`248px`)
  - Up to 4-column stat grids (`repeat(4, 1fr)` on `1180px+`)
  - High-density desktop tables & side-by-side detail/wizard layouts.

---

## 6. Print Preservation (`@media print`)

- Thermal 72mm receipt (`GatePassPrint.jsx`) and A4 visitor/staff receipts (`VisitorPassPrint.jsx`) render outside `.app-shell` and are strictly guarded inside `@media screen` rules so dark mode / workspace shadows / navigation never affect printed passes.
