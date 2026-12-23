import { Link } from 'react-router-dom';
import {
  Plus, ShieldCheck, CalendarDays, GraduationCap,
  BriefcaseBusiness, Clock, Eye, ArrowRight, Zap,
  UserRound, ChartNoAxesCombined
} from 'lucide-react';
import { can } from '../../../shared/access.mjs';
import { useData } from '../hooks/useData';
import { useAuth } from '../context/AuthContext';
import { DataState, Empty, Avatar, time, pretty } from '../components/UI';
import crest from '../assets/logo.jpeg';
import '../styles/gatepass-erp.css';

export default function Dashboard() {
  const query = useData('/reports/dashboard');
  const { user } = useAuth();
  const d = query.data;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';

  const quickActions = [
    can(user, 'passes.create') && ['New gate pass', '/gatepasses/new', Plus, 'blue'],
    can(user, 'passes.pending') && ['Pending queue', '/pending', Clock, 'orange'],
    can(user, 'gate.verify') && ['Guard station', '/guard', ShieldCheck, 'teal'],
    can(user, 'students.view') && ['Student directory', '/students', GraduationCap, 'green'],
    can(user, 'visitors.view') && ['Visitor entry', '/visitors', UserRound, 'pink'],
    can(user, 'reports.view') && ['Reports & export', '/reports', ChartNoAxesCombined, 'purple'],
  ].filter(Boolean);

  const heroKpis = [
    ['Total Generated', d?.totalGenerated ?? d?.today ?? 0, ShieldCheck, 'navy', can(user, 'passes.view') ? '/gatepasses' : '#'],
    ['Student Today', d?.studentToday ?? d?.today ?? 0, GraduationCap, 'blue', can(user, 'passes.view') ? '/gatepasses' : '#'],
    ['Staff Today', d?.staffToday ?? 0, BriefcaseBusiness, 'teal', can(user, 'staff.view') ? '/staff' : '#'],
    ['Pending', d?.pending ?? 0, Clock, 'orange', can(user, 'passes.pending') ? '/pending' : '/gatepasses'],
  ];

  return (
    <div className="dashboard-depth">
      {/* --- Reference Hero Banner: Gate Pass Generator --- */}
      <section className="gp-hero-banner" aria-label="Gate Pass Generator Summary">
        <div className="gp-hero-brand">
          <img className="gp-hero-logo" src={crest} alt="Shree Ram Public School" />
          <div className="gp-hero-copy">
            <h1>Gate Pass Generator</h1>
            <p>Good {greeting}, {user.name.split(' ')[0]} · Live Student &amp; Staff Gate Passes</p>
          </div>
        </div>
        <div className="gp-hero-kpis">
          {heroKpis.map(([label, val, Icon, tone, to]) => (
            <Link key={label} to={to} className="gp-hero-kpi">
              <span className={`gp-hero-kpi-icon ${tone}`}>
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="gp-hero-kpi-meta">
                <span>{label}</span>
                <strong>{Number(val || 0).toLocaleString('en-IN')}</strong>
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* --- Reference Top Tabs: View Gate Pass | + Make Pass --- */}
      <div className="gp-mode-tabs">
        <div className="gp-mode-tab-group" role="tablist" aria-label="Gate pass actions">
          <Link to="/gatepasses" className="gp-mode-tab active-view">
            <Eye size={17} /> View Gate Pass
          </Link>
          {can(user, 'passes.create') && (
            <Link to="/gatepasses/new" className="gp-mode-tab active-make">
              <Plus size={18} /> Make Pass
            </Link>
          )}
          {can(user, 'gate.verify') && (
            <Link to="/guard" className="gp-mode-tab">
              <ShieldCheck size={17} /> Guard QR Scan
            </Link>
          )}
        </div>
        <span className="date-chip">
          <CalendarDays size={16} />
          {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
      </div>

      {/* --- Dual Recent Tables: Students (Left) | Staff (Right) --- */}
      <DataState query={query}>
        {d && (
          <>
            <div className="gp-dual-tables">
              <section className="gp-table-panel" aria-label="Recent student gate passes">
                <div className="gp-table-panel-head">
                  <div className="gp-table-panel-title">
                    <span className="icon-tile blue" style={{ width: 34, height: 34, borderRadius: 10 }}>
                      <GraduationCap size={18} />
                    </span>
                    <div>
                      <h2>Recent Student Gate Passes</h2>
                      <p>Latest issued &amp; pending student passes</p>
                    </div>
                  </div>
                  <Link to="/gatepasses" className="gp-view-link">
                    View All <ArrowRight size={14} />
                  </Link>
                </div>
                <div className="gp-mini-table-wrap">
                  {d.recent?.length ? (
                    <table className="gp-mini-table">
                      <thead>
                        <tr>
                          <th>Student</th>
                          <th>Purpose</th>
                          <th>Date &amp; Time</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.recent.slice(0, 6).map((p) => (
                          <tr key={p._id}>
                            <td>
                              <div className="gp-person-cell">
                                <Avatar name={p.student?.name || 'Student'} photo={p.student?.photo} />
                                <div>
                                  <strong>{p.student?.name || 'Student'}</strong>
                                  <small>
                                    {p.student?.admissionNumber || p.gatePassNumber}
                                    {p.student?.className ? ` · ${p.student.className}-${p.student.section}` : ''}
                                  </small>
                                </div>
                              </div>
                            </td>
                            <td>{pretty(p.requestType || p.reason)}</td>
                            <td style={{ whiteSpace: 'nowrap', fontSize: '0.74rem' }}>{time(p.createdAt)}</td>
                            <td>
                              <span className={`badge badge-${p.status}`}>{pretty(p.status)}</span>
                            </td>
                            <td>
                              <Link to={`/gatepasses/${p._id}`} className="gp-view-link">
                                <Eye size={14} /> View
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div style={{ padding: 20 }}>
                      <Empty title="No student passes yet" description="Recent student gate passes will appear here." />
                    </div>
                  )}
                </div>
              </section>

              <section className="gp-table-panel" aria-label="Recent staff gate passes">
                <div className="gp-table-panel-head">
                  <div className="gp-table-panel-title">
                    <span className="icon-tile teal" style={{ width: 34, height: 34, borderRadius: 10 }}>
                      <BriefcaseBusiness size={18} />
                    </span>
                    <div>
                      <h2>Recent Staff Gate Passes</h2>
                      <p>Latest staff exit &amp; official work passes</p>
                    </div>
                  </div>
                  <Link to={can(user, 'staff.view') ? '/staff' : '/gatepasses'} className="gp-view-link">
                    View All <ArrowRight size={14} />
                  </Link>
                </div>
                <div className="gp-mini-table-wrap">
                  {d.recentStaff?.length ? (
                    <table className="gp-mini-table">
                      <thead>
                        <tr>
                          <th>Staff</th>
                          <th>Purpose</th>
                          <th>Date &amp; Time</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.recentStaff.slice(0, 6).map((p) => (
                          <tr key={p._id}>
                            <td>
                              <div className="gp-person-cell">
                                <Avatar name={p.staff?.name || 'Staff'} photo={p.staff?.photo} />
                                <div>
                                  <strong>{p.staff?.name || 'Staff'}</strong>
                                  <small>
                                    {p.staff?.employeeId || p.passNumber}
                                    {p.department || p.staff?.department ? ` · ${p.department || p.staff?.department}` : ''}
                                  </small>
                                </div>
                              </div>
                            </td>
                            <td>{p.reason || 'Official Work'}</td>
                            <td style={{ whiteSpace: 'nowrap', fontSize: '0.74rem' }}>{time(p.createdAt)}</td>
                            <td>
                              <span className={`badge badge-${p.status}`}>{pretty(p.status)}</span>
                            </td>
                            <td>
                              <Link to="/staff" className="gp-view-link">
                                <Eye size={14} /> View
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div style={{ padding: 20 }}>
                      <Empty title="No staff passes yet" description="Recent staff gate passes will appear here." />
                    </div>
                  )}
                </div>
              </section>
            </div>

            {quickActions.length > 0 && (
              <section className="quick-actions-row" aria-label="Quick actions">
                <div className="quick-actions-head">
                  <span className="icon-tile yellow" style={{ width: '24px', height: '24px', borderRadius: '7px' }}>
                    <Zap size={13} />
                  </span>
                  <span>Quick actions</span>
                </div>
                <div className="quick-actions-grid">
                  {quickActions.map(([label, to, Icon, tone]) => (
                    <Link key={to} to={to} className="quick-action-tile">
                      <span className={`icon-tile ${tone}`}>
                        <Icon size={17} />
                      </span>
                      <span>{label}</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </DataState>
    </div>
  );
}
