import { can, homeFor } from '../../../shared/access.mjs';
import { useState } from 'react';
import { NavLink, Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Cake, LayoutDashboard, Home, Users, Ticket, Plus, Clock, LogOut,
  DoorOpen, UserRoundCheck, BriefcaseBusiness, ScrollText, ChartNoAxesCombined,
  Bell, Settings, ShieldCheck, Search, Menu, X, Sun, Moon, Monitor,
  ScanLine, Bus, MoreHorizontal, PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../hooks/useData';
import { useTheme } from '../hooks/useTheme';
import { Brand, Avatar, pretty } from '../components/UI';

const links = [
  ['Dashboard', '/', LayoutDashboard, 'reports.view'],
  ['Birthday Wishes', '/birthdays', Cake, null],
  ['Students', '/students', Users, 'students.view'],
  ['Gate passes', '/gatepasses', Ticket, 'passes.view'],
  ['New gate pass', '/gatepasses/new', Plus, 'passes.create'],
  ['Pending requests', '/pending', Clock, 'passes.pending'],
  ['Students outside', '/outside', DoorOpen, 'reports.view'],
  ['Visitors', '/visitors', UserRoundCheck, 'visitors.view'],
  ['Staff movement', '/staff', BriefcaseBusiness, 'staff.view'],
  ['Gate logs', '/logs', ScrollText, 'logs.view'],
  ['Reports', '/reports', ChartNoAxesCombined, 'reports.view'],
  ['Notifications', '/notifications', Bell, 'notifications.view'],
  ['Users & access', '/users', ShieldCheck, 'users.manage'],
  ['Settings', '/settings', Settings, 'settings.manage'],
  ['Guard station', '/guard', ShieldCheck, 'gate.verify'],
  ['Gate scanner', '/gate/scanner', ScanLine, 'gate.move'],
  ['Bus staff directory', '/bus-staff', Bus, 'bus-staff.view'],
];

const THEME_LABELS = { light: 'Light', dark: 'Dark', system: 'System' };

export default function AppLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [tabletCollapsed, setTabletCollapsed] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { themeMode, resolvedTheme, setThemeMode, cycleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const dashSummary = useData(can(user, 'reports.view') ? '/reports/dashboard' : null);
  const pendingCount = Number(dashSummary.data?.pending || 0);

  const permittedLinks = links.filter((l) =>
    l[1] === '/birthdays' ? ['ADMIN', 'SUPER_ADMIN'].includes(user.role) : can(user, l[3])
  );

  const ThemeIcon = themeMode === 'system' ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;
  const homePath = can(user, 'reports.view') ? '/' : homeFor(user);
  const gatePassPath = can(user, 'passes.view') ? '/gatepasses' : can(user, 'gate.verify') ? '/guard' : homePath;
  const quickCreatePath = can(user, 'passes.create')
    ? '/gatepasses/new'
    : can(user, 'gate.move')
      ? '/gate/scanner'
      : can(user, 'visitors.create')
        ? '/visitors'
        : can(user, 'staff.request')
          ? '/staff'
          : homePath;
  const studentsPath = can(user, 'students.view')
    ? '/students'
    : can(user, 'staff.view')
      ? '/staff'
      : can(user, 'visitors.view')
        ? '/visitors'
        : homePath;

  return (
    <div
      className={`app-shell ${tabletCollapsed ? 'tablet-collapsed' : ''}`}
      data-theme={resolvedTheme}
      data-theme-mode={themeMode}
    >
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <Link to={homePath} className="brand-link" onClick={() => setOpen(false)}>
          <Brand />
        </Link>
        <button className="mobile-close icon-button" aria-label="Close navigation" onClick={() => setOpen(false)}>
          <X />
        </button>

        <div className="workspace-label">
          SMART GATE PASS <span>ERP</span>
        </div>
        <div className="nav-label">WORKSPACE</div>

        <nav aria-label="Workspace navigation">
          {permittedLinks.map(([name, url, Icon]) => (
            <NavLink
              key={url}
              to={url}
              title={name}
              end={url === '/' || url === '/gatepasses' || url === '/guard'}
              onClick={() => setOpen(false)}
            >
              <Icon size={18} />
              <span className="nav-text">{name}</span>
              {name === 'New gate pass' && <span className="nav-plus">+</span>}
              {url === '/pending' && pendingCount > 0 && (
                <span className="nav-badge">{pendingCount > 99 ? '99+' : pendingCount}</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="drawer-theme-row" role="group" aria-label="Theme mode">
          <span className="drawer-theme-label">Theme</span>
          <div className="drawer-theme-pills">
            {['light', 'dark', 'system'].map((mode) => (
              <button
                key={mode}
                type="button"
                className={themeMode === mode ? 'active' : ''}
                onClick={() => setThemeMode(mode)}
              >
                {THEME_LABELS[mode]}
              </button>
            ))}
          </div>
        </div>

        <div className="sidebar-bottom">
          <div className="safety-note">
            <ShieldCheck size={24} />
            <strong>Every movement. Accounted for.</strong>
            <p>A safer campus starts at the gate.</p>
          </div>
          <button className="logout" title="Sign out" onClick={() => logout().catch(() => {})}>
            <LogOut size={17} /> <span>Sign out</span>
          </button>
          <span className="version">SRPS CAMPUS SUITE · 1.0</span>
        </div>
      </aside>

      {open && <div className="nav-overlay" onClick={() => setOpen(false)} />}

      <div className="main-shell">
        <header className="topbar">
          <button
            type="button"
            className="tablet-sidebar-toggle icon-button"
            aria-label={tabletCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={tabletCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setTabletCollapsed((c) => !c)}
          >
            {tabletCollapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          </button>

          <button
            type="button"
            className="mobile-menu icon-button"
            aria-label="Open navigation"
            onClick={() => setOpen(true)}
          >
            <Menu />
          </button>

          <Link to={homePath} className="mobile-topbar-brand">
            <Brand />
          </Link>

          <div className="tablet-title">Smart Gate Pass</div>

          <div className="breadcrumb">
            Workspace <span>/</span> <strong>Gate management</strong>
          </div>

          {can(user, 'students.view') && (
            <form
              className="global-search"
              onSubmit={(e) => {
                e.preventDefault();
                if (!search.trim()) return;
                navigate(`/search?q=${encodeURIComponent(search.trim())}`);
              }}
            >
              <Search size={17} />
              <input
                aria-label="Global search"
                placeholder="Search students, passes, visitors…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <kbd>↵</kbd>
            </form>
          )}

          <div className="topbar-right">
            {can(user, 'students.view') && (
              <button
                type="button"
                className="mobile-search-trigger icon-button"
                aria-label="Search"
                onClick={() => setMobileSearchOpen((v) => !v)}
              >
                {mobileSearchOpen ? <X size={18} /> : <Search size={18} />}
              </button>
            )}

            <button
              type="button"
              className="theme-toggle"
              onClick={cycleTheme}
              aria-label={`Theme: ${THEME_LABELS[themeMode]}. Click to switch`}
              title={`Theme: ${THEME_LABELS[themeMode]} (click to switch Light / Dark / System)`}
            >
              <ThemeIcon size={17} />
              <span>{THEME_LABELS[themeMode]}</span>
            </button>

            <span className="campus-dot" />
            <span className="campus-label">School workspace</span>

            {can(user, 'notifications.view') && (
              <Link className="icon-button topbar-bell" to="/notifications" aria-label="Notifications">
                <Bell size={19} />
                {pendingCount > 0 && (
                  <span className="bell-badge">{pendingCount > 99 ? '99+' : pendingCount}</span>
                )}
              </Link>
            )}

            <div className="profile">
              <Avatar name={user.name} />
              <div>
                <strong>{user.name}</strong>
                <small>{pretty(user.role)}</small>
              </div>
            </div>
          </div>
        </header>

        {mobileSearchOpen && can(user, 'students.view') && (
          <form
            className="mobile-search-bar"
            onSubmit={(e) => {
              e.preventDefault();
              if (!search.trim()) return;
              setMobileSearchOpen(false);
              navigate(`/search?q=${encodeURIComponent(search.trim())}`);
            }}
          >
            <Search size={17} />
            <input
              autoFocus
              aria-label="Search students, passes, visitors"
              placeholder="Search admission no., name, passes…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="submit" className="button primary small">
              Go
            </button>
          </form>
        )}

        <main>
          <Outlet />
        </main>

        <footer>
          © {new Date().getFullYear()} Shree Ram Public School{' '}
          <span>
            Designed for a safer school day <ShieldCheck size={13} />
          </span>
        </footer>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Mobile bottom navigation">
        <NavLink to={homePath} end className="bottom-nav-item">
          <Home size={20} />
          <span>Home</span>
        </NavLink>

        <NavLink to={gatePassPath} end={gatePassPath === '/gatepasses'} className="bottom-nav-item">
          <Ticket size={20} />
          <span>Gate Pass</span>
        </NavLink>

        <Link
          to={quickCreatePath}
          className={`bottom-nav-fab ${location.pathname === quickCreatePath ? 'active' : ''}`}
          aria-label="Quick create gate pass"
        >
          <span className="fab-circle">
            <Plus size={24} strokeWidth={2.5} />
          </span>
        </Link>

        <NavLink to={studentsPath} className="bottom-nav-item">
          <Users size={20} />
          <span>{can(user, 'students.view') ? 'Students' : 'Campus'}</span>
        </NavLink>

        <button
          type="button"
          className={`bottom-nav-item ${open ? 'active' : ''}`}
          onClick={() => setOpen(true)}
          aria-label="More navigation options"
        >
          <MoreHorizontal size={20} />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
