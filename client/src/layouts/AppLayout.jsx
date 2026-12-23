import { can, homeFor, assignedGateFor } from '../../../shared/access.mjs';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Cake, LayoutDashboard, Home, GraduationCap, Ticket, Plus, Clock, LogOut,
  DoorOpen, UserRound, BriefcaseBusiness, ScrollText, ChartNoAxesCombined,
  Bell, Settings, ShieldCheck, Search, Menu, X, Sun, Moon, Monitor,
  ScanLine, Bus, Ellipsis, PanelLeftClose, PanelLeftOpen, ChevronDown, UserCog
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../hooks/useData';
import { useTheme } from '../hooks/useTheme';
import { Brand, Avatar, pretty } from '../components/UI';

const NAV_GROUPS = [
  {
    title: 'Overview',
    items: [
      ['Dashboard', '/', LayoutDashboard, 'reports.view', 'blue'],
      ['Birthday Wishes', '/birthdays', Cake, null, 'yellow'],
    ],
  },
  {
    title: 'Campus Operations',
    items: [
      ['Gate passes', '/gatepasses', Ticket, 'passes.view', 'blue'],
      ['New gate pass', '/gatepasses/new', Plus, 'passes.create', 'teal'],
      ['Pending requests', '/pending', Clock, 'passes.pending', 'orange'],
      ['Students outside', '/outside', DoorOpen, 'reports.view', 'red'],
      ['Visitors', '/visitors', UserRound, 'visitors.view', 'pink'],
      ['Staff movement', '/staff', BriefcaseBusiness, 'staff.view', 'green'],
    ],
  },
  {
    title: 'Directory & Gate',
    items: [
      ['Students', '/students', GraduationCap, 'students.view', 'blue'],
      ['Guard station', '/guard', ShieldCheck, 'gate.verify', 'teal'],
      ['Gate scanner', '/gate/scanner', ScanLine, 'gate.move', 'green'],
      ['Bus staff', '/bus-staff', Bus, 'bus-staff.view', 'orange'],
    ],
  },
  {
    title: 'Administration',
    items: [
      ['Gate logs', '/logs', ScrollText, 'logs.view', 'teal'],
      ['Reports', '/reports', ChartNoAxesCombined, 'reports.view', 'purple'],
      ['Notifications', '/notifications', Bell, 'notifications.view', 'yellow'],
      ['Users & access', '/users', ShieldCheck, 'users.manage', 'purple'],
      ['Settings', '/settings', Settings, 'settings.manage', 'pink'],
    ],
  },
];

const ROUTE_BREADCRUMBS = [
  ['/gatepasses/new', ['Campus Operations', 'New gate pass']],
  ['/gatepasses/', ['Campus Operations', 'Gate pass details']],
  ['/gatepasses', ['Campus Operations', 'Gate passes']],
  ['/pending', ['Campus Operations', 'Pending requests']],
  ['/outside', ['Campus Operations', 'Students outside']],
  ['/visitors', ['Campus Operations', 'Visitor passes']],
  ['/staff', ['Campus Operations', 'Staff movement']],
  ['/students', ['Directory & Gate', 'Student directory']],
  ['/guard', ['Directory & Gate', 'Guard station']],
  ['/gate/verify/', ['Directory & Gate', 'Pass verification']],
  ['/bus-staff', ['Directory & Gate', 'Bus staff directory']],
  ['/birthdays', ['Overview', 'Birthday wishes']],
  ['/logs', ['Administration', 'Gate & audit logs']],
  ['/reports', ['Administration', 'Reports & exports']],
  ['/notifications', ['Administration', 'Notifications']],
  ['/users', ['Administration', 'Users & permissions']],
  ['/settings', ['Administration', 'School settings']],
  ['/search', ['Workspace', 'Global search']],
  ['/profile', ['Account', 'Profile & preferences']],
  ['/', ['Overview', 'Dashboard']],
];

const THEME_LABELS = { light: 'Light', dark: 'Dark', system: 'System' };

function resolveBreadcrumb(pathname) {
  const match = ROUTE_BREADCRUMBS.find(([prefix]) =>
    prefix === '/' ? pathname === '/' : pathname.startsWith(prefix)
  );
  return match ? match[1] : ['Workspace', 'Gate management'];
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [tabletCollapsed, setTabletCollapsed] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { themeMode, resolvedTheme, setThemeMode, cycleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const profileRef = useRef(null);
  const dashSummary = useData(can(user, 'reports.view') ? '/reports/dashboard' : null);
  const pendingCount = Number(dashSummary.data?.pending || 0);

  useEffect(() => {
    setProfileOpen(false);
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileOpen) return undefined;
    const onPointerDown = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileOpen]);

  const permittedGroups = NAV_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter(([, url, , permission]) =>
        url === '/birthdays' ? ['ADMIN', 'SUPER_ADMIN'].includes(user.role) : can(user, permission)
      ),
    }))
    .filter((group) => group.items.length > 0);

  const ThemeIcon = themeMode === 'system' ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;
  const [crumbSection, crumbTitle] = resolveBreadcrumb(location.pathname);
  const homePath = can(user, 'reports.view') ? '/' : homeFor(user);
  const isGuardMobile = !can(user, 'passes.create') && can(user, 'gate.verify');
  const gatePassPath = can(user, 'passes.view') ? '/gatepasses' : can(user, 'gate.verify') ? '/guard' : homePath;
  const quickCreatePath = can(user, 'passes.create')
    ? '/gatepasses/new'
    : can(user, 'gate.verify')
      ? '/guard'
      : can(user, 'gate.move')
        ? '/gate/scanner'
        : can(user, 'visitors.create')
          ? '/visitors'
          : can(user, 'staff.request')
            ? '/staff'
            : homePath;
  const studentsPath = isGuardMobile && can(user, 'logs.view')
    ? '/logs'
    : can(user, 'students.view')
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

        <div className="workspace-label">
          SMART GATE PASS <span>ERP</span>
        </div>

        <nav className="sidebar-nav-scroll" aria-label="Workspace navigation">
          {permittedGroups.map((group) => (
            <div key={group.title}>
              <div className="nav-group-label">{group.title}</div>
              {group.items.map(([name, url, Icon, , tone]) => (
                <NavLink
                  key={url}
                  to={url}
                  title={name}
                  end={url === '/' || url === '/gatepasses' || url === '/guard'}
                  onClick={() => setOpen(false)}
                >
                  <span className={`icon-tile ${tone}`} style={{ width: '30px', height: '30px', borderRadius: '9px' }}>
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <span className="nav-text">{name}</span>
                  {url === '/pending' && pendingCount > 0 && (
                    <span className="nav-badge">{pendingCount > 99 ? '99+' : pendingCount}</span>
                  )}
                </NavLink>
              ))}
            </div>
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
            <ShieldCheck size={20} />
            <strong>Every movement. Accounted for.</strong>
            <p>A safer campus starts at the gate.</p>
          </div>
          <button
            type="button"
            className="logout"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => logout().catch(() => {})}
          >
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
            className="tablet-sidebar-toggle icon-button has-tooltip"
            aria-label={tabletCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={tabletCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            data-tooltip={tabletCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setTabletCollapsed((c) => !c)}
          >
            {tabletCollapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          </button>

          <button
            type="button"
            className="mobile-menu icon-button"
            aria-label="Open navigation"
            title="Open menu"
            onClick={() => setOpen(true)}
          >
            <Menu size={20} />
          </button>

          <Link to={homePath} className="mobile-topbar-brand">
            <Brand />
          </Link>

          <div className="tablet-title">{crumbTitle}</div>

          <nav className="breadcrumb" aria-label="Breadcrumb">
            <span>{crumbSection}</span>
            <span>/</span>
            <strong>{crumbTitle}</strong>
          </nav>

          {can(user, 'students.view') && (
            <form
              className="global-search"
              onSubmit={(e) => {
                e.preventDefault();
                if (!search.trim()) return;
                navigate(`/search?q=${encodeURIComponent(search.trim())}`);
              }}
            >
              <Search size={16} aria-hidden="true" />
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
                aria-label="Toggle search"
                title="Search"
                onClick={() => setMobileSearchOpen((v) => !v)}
              >
                {mobileSearchOpen ? <X size={18} /> : <Search size={18} />}
              </button>
            )}

            <button
              type="button"
              className="theme-toggle has-tooltip"
              onClick={cycleTheme}
              aria-label={`Theme: ${THEME_LABELS[themeMode]}. Click to switch`}
              title={`Theme: ${THEME_LABELS[themeMode]} (Light / Dark / System)`}
              data-tooltip={`Theme: ${THEME_LABELS[themeMode]}`}
            >
              <ThemeIcon size={16} aria-hidden="true" />
              <span>{THEME_LABELS[themeMode]}</span>
            </button>

            <span className="campus-dot" aria-hidden="true" />
            <span className="campus-label">Live</span>

            {can(user, 'notifications.view') && (
              <Link
                className="icon-button topbar-bell has-tooltip tone-yellow"
                to="/notifications"
                aria-label={pendingCount > 0 ? `Notifications (${pendingCount} pending approvals)` : 'Notifications'}
                title={pendingCount > 0 ? `Notifications (${pendingCount} pending approvals)` : 'Notifications'}
                data-tooltip={pendingCount > 0 ? `${pendingCount} pending approvals` : 'Notifications'}
              >
                <Bell size={18} aria-hidden="true" />
                {pendingCount > 0 && (
                  <span className="bell-badge">{pendingCount > 99 ? '99+' : pendingCount}</span>
                )}
              </Link>
            )}

            <div className="profile-menu-wrap" ref={profileRef}>
              <button
                type="button"
                className="profile-trigger"
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label="Account menu"
                title="Account menu"
                onClick={() => setProfileOpen((v) => !v)}
              >
                <Avatar name={user.name} />
                <div className="profile-trigger-text">
                  <strong>{user.name}</strong>
                  <small>{pretty(user.role)}</small>
                </div>
                <ChevronDown size={15} className="muted" aria-hidden="true" />
              </button>

              {profileOpen && (
                <div className="profile-dropdown" role="menu">
                  <div className="profile-dropdown-head">
                    <strong>{user.name}</strong>
                    <small>{pretty(user.role)}{assignedGateFor(user) ? ` · ${assignedGateFor(user)}` : ''}</small>
                  </div>
                  <Link className="profile-dropdown-item" role="menuitem" to="/profile" onClick={() => setProfileOpen(false)}>
                    <UserCog size={16} /> My profile & permissions
                  </Link>
                  <button
                    type="button"
                    className="profile-dropdown-item"
                    role="menuitem"
                    onClick={cycleTheme}
                  >
                    <ThemeIcon size={16} /> Theme: {THEME_LABELS[themeMode]}
                  </button>
                  <button
                    type="button"
                    className="profile-dropdown-item danger-item"
                    role="menuitem"
                    onClick={() => logout().catch(() => {})}
                  >
                    <LogOut size={16} /> Sign out
                  </button>
                </div>
              )}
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
            <Search size={17} aria-hidden="true" />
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
          aria-label={isGuardMobile ? 'Scan QR code' : 'Quick create gate pass'}
          title={isGuardMobile ? 'Scan QR code' : 'Quick create gate pass'}
        >
          <span className="fab-circle">
            {isGuardMobile ? <ScanLine size={24} strokeWidth={2.3} /> : <Plus size={24} strokeWidth={2.5} />}
          </span>
        </Link>

        <NavLink to={studentsPath} className="bottom-nav-item">
          {isGuardMobile && can(user, 'logs.view') ? <ScrollText size={20} /> : <GraduationCap size={20} />}
          <span>{isGuardMobile && can(user, 'logs.view') ? 'History' : can(user, 'students.view') ? 'Students' : 'Campus'}</span>
        </NavLink>

        <button
          type="button"
          className={`bottom-nav-item ${open ? 'active' : ''}`}
          onClick={() => setOpen(true)}
          aria-label="More navigation options"
          title="More modules"
        >
          <Ellipsis size={20} />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
