import { ShieldCheck, Sun, Moon, Monitor, LogOut, MapPin, KeyRound, CheckCircle2 } from 'lucide-react';
import { permissionsFor, permissionLabels, assignedGateFor } from '../../../shared/access.mjs';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../hooks/useTheme';
import { PageTitle, Avatar, pretty } from '../components/UI';

const THEME_OPTIONS = [
  ['light', 'Light mode', Sun],
  ['dark', 'Dark mode', Moon],
  ['system', 'System default', Monitor],
];

export default function Profile() {
  const { user, logout } = useAuth();
  const { themeMode, resolvedTheme, setThemeMode } = useTheme();
  const activePermissions = permissionsFor(user);
  const gate = assignedGateFor(user);

  return (
    <div style={{ display: 'grid', gap: '20px', maxWidth: '920px' }}>
      <PageTitle
        eyebrow="YOUR WORKSPACE ACCOUNT"
        title="Profile & preferences"
        description="Manage appearance settings and review your assigned campus access."
      >
        <button
          type="button"
          className="button danger"
          onClick={() => logout().catch(() => {})}
        >
          <LogOut size={16} /> Sign out
        </button>
      </PageTitle>

      <section className="card" style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap' }}>
        <Avatar name={user?.name} large />
        <div style={{ flex: 1, minWidth: '200px' }}>
          <h2 style={{ fontSize: '20px', marginBottom: '4px' }}>{user?.name}</h2>
          <p className="muted" style={{ margin: 0 }}>{user?.email || 'Campus account'}</p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
            <span className="badge badge-APPROVED">
              <span className="badge-dot" aria-hidden="true" />
              {pretty(user?.role)}
            </span>
            {gate && (
              <span className="badge badge-ACTIVE">
                <MapPin size={12} /> {gate}
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="section-head" style={{ marginBottom: '14px' }}>
          <div>
            <h2>Appearance theme</h2>
            <p>Active theme: {pretty(resolvedTheme)} ({pretty(themeMode)} mode)</p>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' }}>
          {THEME_OPTIONS.map(([mode, label, Icon]) => {
            const active = themeMode === mode;
            return (
              <button
                key={mode}
                type="button"
                className={`button ${active ? 'primary' : 'secondary'}`}
                aria-pressed={active}
                onClick={() => setThemeMode(mode)}
                style={{ justifyContent: 'flex-start', padding: '12px 14px' }}
              >
                <Icon size={17} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="section-head" style={{ marginBottom: '14px' }}>
          <div>
            <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <KeyRound size={18} /> Active workspace permissions ({activePermissions.length})
            </h2>
            <p>Permissions granted to your role by school administration.</p>
          </div>
        </div>
        {activePermissions.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
            {activePermissions.map((key) => (
              <div
                key={key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  border: '1px solid var(--srps-border)',
                  background: 'var(--srps-surface-alt)',
                }}
              >
                <span className="icon-tile green" style={{ width: '28px', height: '28px', borderRadius: '8px' }}>
                  <CheckCircle2 size={15} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: '12px' }}>{permissionLabels[key] || pretty(key)}</strong>
                  <small className="muted" style={{ fontFamily: 'monospace' }}>{key}</small>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="note">
            <ShieldCheck size={18} />
            <span>No workspace permissions are assigned yet. Contact your administrator.</span>
          </div>
        )}
      </section>
    </div>
  );
}
