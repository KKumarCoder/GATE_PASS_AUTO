# SRPS Smart Gate Pass — Phase 0 Project Audit (`PROJECT_AUDIT.md`)

**Project Root:** `srps-gate-pass/`  
**Live Production URL:** `https://gatepass.srpskanhra.com/`  
**Audit Date:** 2026-12-03  
**Phase Status:** Phase 0 Complete — Ready for User Audit Review before Phase 1 (`DESIGN_SYSTEM.md`)

---

## 1. Architecture & Technology Stack

### Frontend (`client/`)
- **Framework:** React `19.0.0` + Vite `6.3.3` + React Router DOM `7.5.1`
- **Icons & Motion:** `lucide-react` `0.468.0`, `framer-motion` `12.7.4`
- **Charts & QR:** `recharts` `2.15.2`, `html5-qrcode` `2.3.8`
- **Forms & Feedback:** `react-hook-form` `7.56.1`, `react-hot-toast` `2.5.2`
- **HTTP Client:** `axios` `1.8.4` (`client/src/services/api.js` with token refresh interceptor)
- **CSS Tooling:** `@tailwindcss/vite` `4.1.4` installed alongside 5 global stylesheets and 5 component/page-specific stylesheets

### Backend (`server/`)
- **Runtime & Web Framework:** Node.js ESM (`"type": "module"`) + Express `5.1.0`
- **Database:** MongoDB via Mongoose `8.14.1` (`strict: "throw"` schema factory `make()` in `server/models/index.js`)
- **Validation & Security:** `zod` `3.24.3`, `helmet` `8.1.0`, `cors` `2.8.5`, `cookie-parser` `1.4.7`, `express-rate-limit` `7.5.0`, `bcrypt` `6.0.0`, `jsonwebtoken` `9.0.2`
- **Media, Exports & Documents:** `sharp` `0.35.4`, `multer` `2.0.2`, `pdfkit` `0.17.1`, `qrcode` `1.5.4`, `exceljs` `4.4.0`, `csv-parse` `5.6.0`, `yauzl` `3.4.0`, `cloudinary` `2.11.0`, `nodemailer` `10.0.13`
- **Background Jobs (`server/server.js`):**
  - Every 60s: `expirePasses()` (`server/services/expiry.service.js`)
  - Every 60s: `deliverBirthdays()` (`server/services/birthday/service.js`)
- **Automated Tests:** Node built-in test runner (`node --test`), `supertest`, `mongodb-memory-server` (74 tests verified passing across core suites).

### Shared Logic (`shared/`)
- `shared/access.mjs`: Shared RBAC role defaults, 24 permission keys, permission dependency graph, `can()`, `permissionsFor()`, `homeFor()`, `assignedGateFor()`
- `shared/recurring.mjs`: Recurring pass IST scheduling & exit window helpers (`schoolTime`, `recurringExitIssue`, `validityDates`)
- `shared/card.mjs`: Shared birthday card template/class-mapping definitions

---

## 2. Client Route Inventory (`client/src/main.jsx`)

| Path | Component | Access Rule / Permission | Shell Layout |
|---|---|---|---|
| `/login` | `Login` (`pages/Auth.jsx`) | Public (`LoginRoute` redirects authenticated users to `homeFor(user)`) | Standalone split-screen auth |
| `/reset-password/:token` | `ResetPassword` (`pages/Auth.jsx`) | Public recovery link | Standalone `.public-page` |
| `/parent/approve/:token` | `ParentApproval` (`pages/Auth.jsx`) | Public single-use parent decision link | Standalone `.public-page` |
| `/parent/pass/:token` | `ParentPass` (`pages/Auth.jsx`) | Public digital pass view & QR print | Standalone `.public-page` |
| `/gate/scanner` | `GateScanner` (`pages/GateScanner.jsx`) | `gate.move` (also forced home for `scannerOnly` guard accounts) | Standalone kiosk/tablet UI |
| `/gatepasses/:id/print` | `GatePassPrint` (`pages/GatePassPrint.jsx`) | `passes.view` | Standalone 72mm thermal receipt |
| `/` | `Dashboard` (`pages/Dashboard.jsx`) | `reports.view` | `AppLayout` |
| `/birthdays` | `Birthdays` (`pages/Birthdays.jsx`) | Roles `ADMIN`, `SUPER_ADMIN` | `AppLayout` |
| `/students` | `Students` (`pages/Students.jsx`) | `students.view` | `AppLayout` |
| `/gatepasses` | `Passes` (`pages/Passes.jsx`) | `passes.view` | `AppLayout` |
| `/gatepasses/new` | `NewPass` (`pages/Passes.jsx`) | `passes.create` | `AppLayout` |
| `/gatepasses/:id` | `PassDetail` (`pages/Passes.jsx`) | `passes.view` | `AppLayout` |
| `/pending` | `Passes pending` (`pages/Passes.jsx`) | `passes.pending` | `AppLayout` |
| `/outside` | `Passes outside` (`pages/Passes.jsx`) | `reports.view` | `AppLayout` |
| `/visitors` | `Visitors` (`pages/Operations.jsx`) | `visitors.view` | `AppLayout` |
| `/staff` | `Staff` (`pages/Operations.jsx`) | `staff.view` | `AppLayout` |
| `/users` | `Users` (`pages/Users.jsx`) | `users.manage` | `AppLayout` |
| `/logs` | `Logs` (`pages/Operations.jsx`) | `logs.view` | `AppLayout` |
| `/notifications` | `Logs notifications` (`pages/Operations.jsx`) | `notifications.view` | `AppLayout` |
| `/reports` | `Reports` (`pages/Operations.jsx`) | `reports.view` | `AppLayout` |
| `/bus-staff` | `BusStaff` (`pages/Operations.jsx`) | `bus-staff.view` | `AppLayout` |
| `/settings` | `Settings` (`pages/Operations.jsx`) | `settings.manage` | `AppLayout` |
| `/search` | `GlobalSearch` (`pages/Operations.jsx`) | `students.view` | `AppLayout` |
| `/guard`, `/guard/scanner`, `/gate/verify/:token` | `Guard` (`pages/Guard.jsx`) | `gate.verify` | `AppLayout` |
| `/no-access` | Fallback card | Authenticated | `AppLayout` |
| `*` | 404 fallback card | Authenticated | `AppLayout` |

**Observation on Master Prompt's "Profile" item:** Currently there is no dedicated `/profile` route; user identity/role appears only as a static badge in the topbar (`AppLayout.jsx`), and user password/role/PIN controls live inside `/users` modals for Admins.

---

## 3. Module, Subpage, Modal & Feature Inventory

### A. Global Shell (`client/src/layouts/AppLayout.jsx`)
- **Sidebar (`links`, 17 items):** Dashboard, Birthday Wishes, Students, Gate passes, New gate pass, Pending requests (with live count badge), Students outside, Visitors, Staff movement, Gate logs, Reports, Notifications, Users & access, Settings, Guard station, Gate scanner, Bus staff directory + Theme pills inside mobile/tablet drawer + Safety note + Sign out + Version footer.
- **Topbar:** Tablet sidebar collapse toggle (`PanelLeftClose`/`PanelLeftOpen`), Mobile drawer hamburger (`Menu`), Mobile brand, Tablet title, static Breadcrumb (`Workspace / Gate management`), Global search input (`students.view`), Mobile search toggle + expandable `.mobile-search-bar`, Theme switcher button (`Light / Dark / System`), Campus status dot/label, Notifications bell with pending badge (`notifications.view`), User profile display.
- **Mobile Bottom Navigation:** `Home`, `Gate Pass`, floating centre `+` FAB (`quickCreatePath`), `Students/Campus`, `More` (opens drawer).

### B. Operational Modules
1. **Dashboard (`Dashboard.jsx`)**
   - 8 clickable/semantic KPI cards powered by `/reports/dashboard`: Today's gate passes, Students outside (with overdue note), Students returned, Pending approvals, Approved requests, Rejected requests, Visitor passes, Emergency passes.
   - Welcome banner CTA (`Open guard station` / `View gate passes`).
   - 4 Recharts charts (`AreaChart` 7-day gate pass activity, `PieChart` 7-day reasons for leaving, `BarChart` passes by class, `BarChart` 7-day late returns).
   - `Recent gate passes` (`PassTable`) + `Frequent gate passes` leaderboard (last 30 days).
2. **Birthday Wishes (`Birthdays.jsx` + `BirthdayAutomation.jsx`)**
   - Multi-tab view (`today`, templates/automation config, class rules, preview modal), send/retry birthday WhatsApp cards, background/layout configuration, presets (`Balvatika`, `Class 1–5`, `Class 6–8`, `Class 1–8`, `Class 9–12`).
3. **Students Directory (`Students.jsx`)**
   - Status filter pills (`ACTIVE`, `INACTIVE`, `ALUMNI`, All), relevance-ranked search (admission no., name, father, mobile, email), Class & Section filters, multi-page bulk checkbox selection + bulk delete modal with per-student error reporting.
   - Row actions (icon buttons): View (`Eye`), Edit (`Pencil`), Activate/Deactivate (`UserCheck`/`UserX`), Delete (`Trash2`).
   - Modals: `StudentForm` (add/edit with `PhotoUpload` & 18 fields), Student Profile summary (`Create gate pass` shortcut + Delete), Bulk Delete confirmation, Single Delete confirmation.
4. **Gate Passes Lifecycle (`Passes.jsx`, `PassTable.jsx`, `GatePassDocument.jsx`, `GatePassPrint.jsx`)**
   - **List (`Passes`):** Type tabs (`ALL`, `STUDENT`, `STAFF`), Active/Deleted archive toggle (Admin), Search + Status + Date range (`From`/`To`) + Rows/page (`5, 10, 20, 50`), Modals for Status Update (Cancel/Reject with reason), Archive Delete, Restore pass, Staff pass details modal, Staff print modal (`VisitorPassPrint kind="staff"`).
   - **Pending Requests (`/pending`):** Renders `PendingStaffPasses` queue (staff movement approvals) + student `ADMIN_APPROVAL_PENDING` list.
   - **Students Outside (`/outside`):** Responsive `.outside-grid` cards highlighting `OVERDUE` vs `EXITED`.
   - **Creation Wizard (`NewPass`, 4 steps):**
     - Step 1: Live student search with prefix/exact admission ranking.
     - Step 2: Recurrence (`SINGLE`, `WEEKLY`, `MONTHLY`), Request Type (`PARENT_REQUEST`, `EMERGENCY`, etc.), Requested Exit, Return Required toggle, Bus selection (`BusDriver` list), Accompanying Person (`Father`, `Mother`, `Guardian`, `Self`, custom) with guardian auto-fill, Optional Manual Override (admin skip reason) or Emergency authority details.
     - Step 3 (`PARENT_VERIFICATION_PENDING`): OTP banner (SMS or Dev Console), **`UpdateParentMobileBox`** (update closed/lost parent mobile & send OTP without losing daily lock), 6-digit OTP verify form, Resend OTP (60s cooldown), Send Approval Link.
     - Step 4: Admin immediate approval (`Approve & Print` -> QR preview + Print 58mm / Download PDF / View Pass / Create Another Pass).
   - **Pass Detail (`PassDetail`):** Official `GatePassDocument` preview, recurring daily exit history, OTP send (SMS/Email) & verify + `UpdateParentMobileBox` + Approval Link + Approve + Reject/Cancel modals + Download PDF + Print Again 58mm + Share via WhatsApp.
   - **72mm Thermal Print (`GatePassPrint.jsx`):** Dynamic `@page { size: 72mm <height>mm; margin: 0 }`, QR readiness guard before printing.
5. **Visitors (`Operations.jsx` `Visitors` + `VisitorPassPrint.jsx`)**
   - Search, gate selector (`guard`), create visitor modal (`SimpleForm` with photo upload, ID last 4 digits, purpose, person to meet, vehicle, expected exit), QR badge modal (`VisitorPassPrint`), Check-in / Check-out actions.
6. **Staff Movement (`Operations.jsx` `Staff` + `StaffDirectory.jsx` + `StaffPassForm.jsx` + `PendingStaffPasses.jsx`)**
   - Staff topbar action buttons (Create staff gate pass, Sync bus staff, Add new staff), searchable/filterable `StaffDirectory` table with pagination, Edit/Add modal, Activate/Deactivate, Delete confirmation, `StaffPassForm` with OTP verification (`staff-passes/send-otp`), `VisitorPassPrint kind="staff"` modal, `PendingStaffPasses` approve/exit/return queue.
7. **Gate Logs & Notifications (`Operations.jsx` `Logs`)**
   - Paginated (50/page) Gate Events vs Audit History toggle (`audit.view`), and Notification Delivery History (`/notifications`) showing `SENT`/`FAILED`/`UNCONFIGURED`/`DEVELOPMENT_ONLY` & provider error details.
8. **Reports (`Operations.jsx` `Reports`)**
   - 3 report kinds (`gatepasses`, `visitors`, `staff`), debounced student filter dropdown, From/To IST dates, Class, Section, Status, Reason, Created By, Movement View, Emergency toggle; exports to `CSV`, `XLSX`, `PDF`.
9. **Guard Station (`Guard.jsx`) & Dedicated Gate Scanner (`GateScanner.jsx`)**
   - `Guard.jsx`: Gate selector, `Html5Qrcode` camera scanner + manual pass lookup (`verify/:token` or `manual/:number`), color-coded validity banner, identity summary, movement action (`MARK STUDENT EXIT/RETURN`, `MARK STAFF EXIT/RETURN`, `CHECK VISITOR IN/OUT`), retry buttons for failed Parent WhatsApp & Bus Driver Email/WhatsApp notices.
   - `GateScanner.jsx`: Full-screen kiosk QR scanner (`scannerOnly` guard flow), Web Audio API beep feedback, continuous auto-reset timer (`resetDelay`), offline detection indicator.
10. **Bus Staff Directory (`Operations.jsx` `BusStaff`)**
    - Ranked search by Bus No. / Staff ID / Driver Name, paginated list, WhatsApp enabled badge + optional dedicated WhatsApp number, Add/Edit modal with photo upload, confirm delete.
11. **Users & Access Management (`Users.jsx`)**
    - Accounts list, search/role/status filters, Role-based permission presets + `MODULE_CATEGORIES` custom granular permission toggles with automatic dependency resolution (`withDependencies`, `togglePermission`), Modals: Create user, Edit access/permissions/assigned gate/scannerOnly, Set 6-digit Guard PIN, Direct Admin Password Reset, Password Recovery link generator, Permanent User Delete.
12. **Settings (`Operations.jsx` `Settings`)**
    - School identity (name, address, logo upload), Gate names (multi-line), Pass validity hours (1–24), OTP expiry minutes (1–5), Emergency override toggle, OTP & WhatsApp integration readiness status, **Parent Exit WhatsApp (APITxT)** enable/template/language/uploaded header image URL, **Bus Driver WhatsApp (APITxT)** enable/template/language/uploaded header image URL, Custom Notification Templates (`requested`, `approved`, `exited`, `returned`).
13. **Global Search (`Operations.jsx` `GlobalSearch`)**
    - Unified search results across Students, Gate Passes, and Visitors.

---

## 4. Backend API Endpoint Inventory (`server/app.js` + `server/routes/*.js`)

All JSON routes live under `/api` with CORS origin verification, `helmet`, `Cache-Control: no-store`, Zod schema validation, and `/api` global rate limiting (`180/min`).

- **Health (`app.js`):** `GET /api/health`
- **Auth (`routes/auth.js` -> `/api/auth`):**
  - `POST /login`, `POST /guard-pin`, `POST /refresh`, `POST /logout`, `GET /me`, `POST /recovery/:id` (`SUPER_ADMIN`), `POST /reset-password`
- **Public Parent Links (`routes/gatepasses.js` -> `/api/parent`):**
  - `GET /pass/:token`, `GET /:token`, `POST /:token` (rate limited `20/15min`)
- **Student Gate Passes (`routes/gatepasses.js` -> `/api/gatepasses`):**
  - `GET /` (student/staff passes, archived filter, date range, pagination), `POST /`, `POST /scan`, `DELETE /:id`, `POST /:id/restore`
  - `GET /verify/:token`, `GET /manual/:number`, `GET /:id`
  - `POST /:id/send-otp`, `POST /:id/verify-otp`, `POST /:id/update-parent-mobile`, `POST /:id/approval-link`
  - `POST /:id/approve`, `POST /:id/reject`, `POST /:id/cancel`, `POST /:id/exit`, `POST /:id/return`
  - `POST /:id/retry-parent-notice`, `POST /:id/retry-driver-notice`
  - `GET /:id/qr`, `GET /:id/pdf`, `POST /:id/share`
- **Birthdays (`routes/birthdays.js` -> `/api/birthdays`):**
  - `GET /media/:token` (opaque expiring card bearer endpoint), `GET /`, `PUT /`, `GET /preview/:id`, `POST /retry/:id`, `POST /send/:id`
- **Reports & Analytics (`routes/reports.js` -> `/api/reports`):**
  - `GET /dashboard`, `GET /outside-campus`, `GET /` (JSON/CSV/XLSX/PDF exports up to 5,000 rows)
- **Management & Campus Ops (`routes/management.js` -> `/api`):**
  - Uploads: `POST /uploads`, `GET /uploads/:file`
  - Students: `GET /students`, `GET /students/:id`, `POST /students`, `PATCH /students/:id/status`, `PUT /students/:id`, `DELETE /students/:id`, `POST /students/import`
  - Bus Staff: `GET /bus-drivers`, `GET /bus-staff`, `POST /bus-staff`, `PUT /bus-staff/:id`, `DELETE /bus-staff/:id`
  - Users: `GET /users`, `POST /users`, `PATCH /users/:id`, `PATCH /users/:id/pin`, `PATCH /users/:id/password`, `DELETE /users/:id`
  - Settings & Logs: `GET /settings`, `PUT /settings`, `GET /gate-logs`, `GET /audit-logs`, `GET /notifications`
  - Visitors: `GET /visitors`, `POST /visitors`, `GET /visitors/:id/qr`, `POST /visitors/:id/check-in`, `POST /visitors/:id/check-out`
  - Staff Directory & Staff Passes: `GET /staff-directory`, `POST /staff-directory`, `PUT /staff-directory/:id`, `PATCH /staff-directory/:id/status`, `DELETE /staff-directory/:id`, `POST /staff-directory/sync-bus-staff`, `GET /staff-passes`, `GET /staff-passes/:id/print`, `POST /staff-passes/send-otp`, `POST /staff-passes`, `POST /staff-passes/:id/approve`, `POST /staff-passes/:id/exit`, `POST /staff-passes/:id/return`

---

## 5. Database Models Inventory (`server/models/index.js`)

21 Mongoose models (all `strict: "throw"` schema mode):
`User`, `Session`, `Student`, `BusDriver`, `GatePass`, `DeletedGatePass`, `GatePassDailyLock`, `OTPVerification`, `VisitorPass`, `StaffMember`, `StaffOTP`, `StaffPass`, `GateEvent`, `AuditLog`, `Notification`, `SystemSetting`, `Counter`, `RateBucket`, `BirthdayConfig`, `BirthdayDelivery`, `BirthdayMedia`.

---

## 6. Authentication & Authorization Inventory (`shared/access.mjs`, `server/middleware/auth.js`)

- **Token Model:** Short-lived JWT Access Token (`HS256`, `iss: srps`, `aud: srps-staff`) + HttpOnly rotated `Session` Refresh Cookie + `sessionVersion` revocation check + active-flag verification.
- **Guard PIN Login:** 6-digit PIN lookup (`guardPinLookup` / `guardPinHash`), optionally sets `scannerOnly` locking user to `/gate/scanner` & assigned gate (`enforceGate`).
- **Roles (6):** `SUPER_ADMIN`, `ADMIN`, `PRINCIPAL`, `TEACHER`, `RECEPTION`, `SECURITY_GUARD`.
- **Permissions (24 keys + implicit `users.manage` for admins):** Controlled via `can(user, permission)` and `requirePermission(...)`, with dependency cascade (`dependencies` map) and teacher pass-scoping (`scoped(req)` in `gatepasses.js`).

---

## 7. External Integrations Inventory (`server/services/`)

1. **APITxT SMS OTP** (`services/otp/apitxt.service.js`) & **Email OTP / Notifications** (`services/email.service.js` via `nodemailer`)
2. **APITxT WhatsApp Notifications** (`services/whatsapp/whatsapp.service.js`, `services/birthday/apitxt.js`) — Parent exit alerts, Bus driver exit alerts, Birthday cards (with optional Cloudinary/URL header images)
3. **Meta WhatsApp Cloud API** (`services/whatsapp/providers/metaProvider.js`, `services/birthday/meta.js`)
4. **Cloudinary + Local Authenticated Uploads** (`services/cloudinary.js`, `routes/management.js`) with `sharp` image re-encoding (stripping unsafe scripts/formats)
5. **Document & QR Engines** (`services/pdf/pdf.service.js` PDFKit, `services/qr/qr.service.js` QRCode + SHA-256 token hashes)
6. **Scheduled Automations** (`expiry.service.js` & `birthday/service.js`)

---

## 8. Existing Design-System & Component Inventory

### Stylesheets & Theme
- `client/src/styles.css` (116 lines): Original flat blue (`#173762`) ERP styles.
- `client/src/workspace.css` (167 lines): Purple glassmorphic override (`--blue: #5046d9`, `backdrop-filter: blur(...)`).
- `client/src/soft-depth.css` (330 lines): Neumorphic 3D surface override (`--depth-surface: #eaf0f5`, dark mode `#202d40`, heavy inset/outset shadows on every card, button, input, and badge).
- `client/src/typography.css` (10 lines): Font normalization.
- `client/src/responsive.css` (1,260 lines): Tablet & Mobile overrides relying heavily on `!important` selectors.
- Module CSS: `Users.css`, `BirthdayAutomation.css`, `GateScanner.css`, `GatePassPrint.css`, `GatePassDocument.css`, `VisitorPassPrint.css`, `app-loader.css`.
- Theme persistence (`hooks/useTheme.js`): Stores `'light' | 'dark' | 'system'` in `localStorage['srps-theme']`, applies `data-theme` in React `useEffect`.

### Reusable Components (`client/src/components/`)
- `UI.jsx`: `Brand`, `Badge`, `Avatar` (blob loader for `/api/uploads` + Cloudinary URLs), `PageTitle`, `Empty`, `Loading`/`AppLoader`, `ErrorState`, `DataState`, `Modal`, `Field`, `Pager`, `Table`, `act`, `PhotoUpload`.
- `PassTable.jsx`, `GatePassDocument.jsx`, `VisitorPassPrint.jsx`, `PendingStaffPasses.jsx`, `StaffDirectory.jsx`, `StaffPassForm.jsx`, `BirthdayAutomation.jsx`, `AppLoader.jsx`.

---

## 9. Visual, Dark Mode, Icon & Responsive Audit Findings (Issues to Fix)

### 1. Design System & Theme Bugs
- **Flash of unstyled/wrong theme on load:** `client/index.html` lacks an inline blocking script to set `data-theme` before React boots (`useTheme` runs inside `useEffect`), risking a white flash for Dark/System-dark users.
- **Dark Mode Broken Inline Colors (`Passes.jsx` & subcomponents):** Several inline styles hardcode light hexes inside `Passes.jsx` (`#fafcff`, `#eef4ff`, `#ffffff`, `#172b4d`, `#1c365b`, `#dce4f0`, `#143c68`) and `PassTable.jsx` (`#eaf5f0`/`#eaf0fc` badges), creating jarring bright boxes / unreadable text in Dark Mode.
- **Neumorphic Overload & CSS Cascade Conflicts:** `styles.css` -> `workspace.css` -> `soft-depth.css` -> `responsive.css` fight each other across ~1,883 lines with extensive `!important` rules instead of a single unified CSS token system (`Blue #2875E8`, `Yellow #F5B91B`, `Green #19A66A`, `Orange #F28A24`, `Red #E84C55`, `Pink #E66BA6`, `Purple #8756E8`, `Teal #18A6A6`).
- **Print Safety:** Thermal print (`GatePassPrint.jsx`) and Digital pass (`GatePassDocument.jsx` / `VisitorPassPrint.jsx`) must remain 100% crisp high-contrast black-on-white when printed (`@media print`).

### 2. Navigation & Header Gaps
- **Hardcoded Breadcrumb:** `AppLayout.jsx` always displays `Workspace / Gate management` regardless of active route.
- **Static Profile Display:** Topbar profile widget is non-interactive (missing compact profile/role menu with Sign out + theme shortcut).
- **Unorganized Monochrome Sidebar:** 17 sidebar navigation items sit in one flat monochrome list (`#8391ad`) rather than colour-coded semantic groups (Overview, Campus Operations, People & Directory, Administration & Security).

### 3. Responsive & Mobile App UX Gaps (320px–1023px)
- **Horizontal Table Scrolling Instead of Native Mobile Cards:** `Students.jsx`, `PassTable.jsx` (`Passes` / `Pending` / `Reports`), `Visitors`, `StaffDirectory.jsx`, `Logs` (`Gate Logs` / `Notifications`), `BusStaff`, and `Users.jsx` all fall back to horizontal scrolling (`min-width: 620px`) on mobile (`<768px`) instead of dedicated responsive mobile card lists.
- **Filter Overflow on Mobile:** `Reports` (up to 11 filter inputs), `Passes`, `Students`, and `StaffDirectory` stack tall filter forms above content; collapsible filter drawer / compact mobile filter sheet is needed.
- **Modals on Mobile:** Modals currently center with small padding rather than acting as ergonomic bottom-sheets / full-height mobile sheets on small viewports.
- **Print & Scanner Pages:** `GatePassPrint.jsx` has screen controls that must stay usable on mobile/tablet while keeping 72mm `@page` print untouched.

### 4. Iconography, Accessibility & Button Density
- **Missing Tooltips & Text-Heavy Secondary Buttons:** Several action buttons (e.g., `Visitors` `View QR`/`Check in`/`Check out`, `Passes` row `Restore pass`, `Reports` export buttons, `Logs` toggle, `Students`/`BusStaff` confirmation actions) can be standardized with consistent Lucide icons, `aria-label`s, and accessible tooltips, while keeping primary CTAs clear and keeping non-colour indicators (icons + labels) on every status badge for WCAG compliance.
- **Chart Readability & Dark Theme:** Recharts axes, grid lines (`stroke="#edf0f5"` hardcoded in `Dashboard.jsx:123`), pie slices, and tooltips need theme-aware CSS tokens and responsive legends on 320px–390px viewports.

---

## 10. Phased Implementation Checklist

- [x] **PHASE 0 — PROJECT AUDIT** (`PROJECT_AUDIT.md` complete)
- [ ] **PHASE 1 — DESIGN SYSTEM** (`DESIGN_SYSTEM.md` + semantic CSS tokens, Dark/Light/System zero-flash theme init, unified UI primitives)
- [ ] **PHASE 2 — GLOBAL LAYOUT** (Grouped colourful sidebar, route-aware breadcrumbs, global search, notification bell, interactive profile menu, theme switcher, tablet collapse, mobile bottom nav & FAB)
- [ ] **PHASE 3 — DASHBOARD** (8-metric colourful grid, quick actions, theme-aware responsive charts, mobile card feed)
- [ ] **PHASE 4 — CORE MODULES** (`Passes` list/wizard/detail/outside/pending + `Students` + `Guard` & `GateScanner` + `Visitors` + `Staff` directory & passes)
- [ ] **PHASE 5 — SECONDARY MODULES** (`Birthdays`, `Reports`, `Logs` & `Notifications`, `BusStaff`, `Users` & permissions, `Settings`, `GlobalSearch`, `Auth` pages, `Print` screen wrappers)
- [ ] **PHASE 6 — RESPONSIVE VALIDATION** (320px, 360px, 375px, 390px, 414px, 430px, 768px, 820px, 1024px, 1280px, 1440px, 1920px checks)
- [ ] **PHASE 7 — FUNCTIONAL REGRESSION** (Auth, RBAC, Gate Pass lifecycle, OTP, Parent Mobile Update, Approvals, Exit/Return, Visitors, Staff, Exports, Notifications)
- [ ] **PHASE 8 — FINAL QA & REPORT** (`npm run build`, server test suite, browser audit, `FINAL_IMPLEMENTATION_REPORT.md`)
