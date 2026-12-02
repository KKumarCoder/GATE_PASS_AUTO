import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Ticket, DoorOpen, CheckCheck, Clock, CheckCircle2, XCircle,
  UserRound, Siren, Plus, ArrowUpRight, ShieldCheck, CalendarDays,
  ChevronRight, GraduationCap, ChartNoAxesCombined, Zap
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, BarChart, Bar, Cell, PieChart, Pie
} from 'recharts';
import { can } from '../../../shared/access.mjs';
import { useData } from '../hooks/useData';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../hooks/useTheme';
import { PageTitle, DataState, Empty, Avatar } from '../components/UI';
import { PassTable } from '../components/PassTable';

const PIE_COLORS = [
  '#2875E8',
  '#F5B91B',
  '#19A66A',
  '#F28A24',
  '#E84C55',
  '#E66BA6',
  '#8756E8',
  '#18A6A6',
];

export default function Dashboard() {
  const query = useData('/reports/dashboard');
  const { user } = useAuth();
  const { resolvedTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const d = query.data;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';

  const isDark = resolvedTheme === 'dark';
  const gridStroke = isDark ? '#243452' : '#E7EDF6';
  const axisTickColor = isDark ? '#8EA3C4' : '#64748B';

  const metrics = d ? [
    ['Today’s gate passes', d.today, Ticket, 'blue', 'Created today', can(user, 'passes.view') ? '/gatepasses' : null],
    ['Students outside', d.outside, DoorOpen, 'teal', `${d.late} overdue returns`, '/outside'],
    ['Students returned', d.returned, CheckCheck, 'green', 'Returned today', '/outside'],
    ['Pending approvals', d.pending, Clock, 'orange', 'Awaiting review', can(user, 'passes.pending') ? '/pending' : '/gatepasses'],
    ['Approved requests', d.approved, CheckCircle2, 'green', 'Cleared today', can(user, 'passes.view') ? '/gatepasses' : null],
    ['Rejected requests', d.rejected, XCircle, 'red', 'Declined today', can(user, 'passes.view') ? '/gatepasses' : null],
    ['Visitor passes', d.visitors, UserRound, 'pink', 'Issued today', can(user, 'visitors.view') ? '/visitors' : null],
    ['Emergency passes', d.emergency, Siren, 'red', 'Override exits', can(user, 'passes.view') ? '/gatepasses' : null],
  ] : [];

  const quickActions = [
    can(user, 'passes.create') && ['New gate pass', '/gatepasses/new', Plus, 'blue'],
    can(user, 'passes.pending') && ['Pending queue', '/pending', Clock, 'orange'],
    can(user, 'gate.verify') && ['Guard station', '/guard', ShieldCheck, 'teal'],
    can(user, 'students.view') && ['Student directory', '/students', GraduationCap, 'green'],
    can(user, 'visitors.view') && ['Visitor entry', '/visitors', UserRound, 'pink'],
    can(user, 'reports.view') && ['Reports & export', '/reports', ChartNoAxesCombined, 'purple'],
  ].filter(Boolean);

  return (
    <div className="dashboard-depth">
      <PageTitle
        eyebrow="YOUR CAMPUS, AT A GLANCE"
        title={`Good ${greeting}, ${user.name.split(' ')[0]}.`}
        description="Live departures, approvals, and gate security across campus."
      >
        <span className="date-chip">
          <CalendarDays size={16} />
          {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
        {can(user, 'passes.create') && (
          <Link className="button primary dashboard-create-btn" to="/gatepasses/new">
            <Plus size={17} /> New gate pass
          </Link>
        )}
      </PageTitle>

      <div className="welcome-banner">
        <div className="banner-icon">
          <ShieldCheck size={28} />
        </div>
        <div className="banner-copy">
          <strong>Safer departures. Peace of mind.</strong>
          <p>Every pass verified, every student accounted for.</p>
        </div>
        <Link to={can(user, 'gate.verify') ? '/guard' : '/gatepasses'}>
          <span className="banner-cta-text">{can(user, 'gate.verify') ? 'Open guard station' : 'View gate passes'}</span>
          <ArrowUpRight size={17} />
        </Link>
        <div className="banner-circles" />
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

      <DataState query={query}>
        {d && (
          <>
            <div className="stats-grid">
              {metrics.map(([label, value, Icon, color, note, target], i) => {
                const content = (
                  <>
                    <div className="stat-top">
                      <span>{label}</span>
                      <div className={`stat-icon ${color}`}>
                        <Icon size={19} aria-hidden="true" />
                      </div>
                    </div>
                    <div className="stat-number">{String(value).padStart(2, '0')}</div>
                    <small>
                      <span className={`dot ${color}`} aria-hidden="true" />
                      {note}
                    </small>
                    <ChevronRight size={18} className="stat-chevron" aria-hidden="true" />
                  </>
                );

                return (
                  <motion.div
                    className={`stat-card tone-${color} ${target ? 'stat-card-link' : ''}`}
                    key={label}
                    initial={reduceMotion ? false : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.32, delay: reduceMotion ? 0 : i * 0.035 }}
                  >
                    {target ? <Link to={target} className="stat-card-anchor">{content}</Link> : content}
                  </motion.div>
                );
              })}
            </div>

            <div className="chart-grid">
              <section className="card chart-card">
                <div className="section-head">
                  <div>
                    <h2>Gate pass activity</h2>
                    <p>Daily campus pass volume</p>
                  </div>
                  <span className="date-chip small">Last 7 days</span>
                </div>
                {d.byDay.length ? (
                  <ResponsiveContainer width="100%" height={245}>
                    <AreaChart data={d.byDay} margin={{ left: -20, right: 14, top: 18 }}>
                      <defs>
                        <linearGradient id="srpsBlueArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#2875E8" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="#2875E8" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke={gridStroke} />
                      <XAxis dataKey="_id" tickFormatter={(v) => v.slice(5)} axisLine={false} tickLine={false} tick={{ fill: axisTickColor, fontSize: 11 }} />
                      <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: axisTickColor, fontSize: 11 }} />
                      <Tooltip />
                      <Area type="monotone" dataKey="count" name="Gate passes" stroke="#2875E8" strokeWidth={3} fill="url(#srpsBlueArea)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <Empty title="Your activity chart starts here" description="Daily gate pass totals appear as requests are created." />
                )}
              </section>

              <section className="card chart-card">
                <div className="section-head">
                  <div>
                    <h2>Reasons for leaving</h2>
                    <p>Pass requests · last 7 days</p>
                  </div>
                </div>
                {d.reasons.length ? (
                  <>
                    <ResponsiveContainer width="100%" height={180}>
                      <PieChart>
                        <Pie data={d.reasons} dataKey="count" nameKey="_id" innerRadius={50} outerRadius={78} paddingAngle={3}>
                          {d.reasons.map((r, i) => (
                            <Cell key={r._id} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="legend">
                      {d.reasons.map((r, i) => (
                        <span key={r._id} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ width: 8, height: 8, borderRadius: 99, background: PIE_COLORS[i % PIE_COLORS.length], flexShrink: 0 }} aria-hidden="true" />
                          {r._id.replaceAll('_', ' ')} <strong>{r.count}</strong>
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <Empty title="No requests yet" description="Reasons will be summarized here." />
                )}
              </section>
            </div>

            <section className="card table-card">
              <div className="section-head">
                <div>
                  <h2>Recent gate passes</h2>
                  <p>The latest requests and their live status</p>
                </div>
                <Link className="text-link" to="/gatepasses">
                  View all passes <ArrowUpRight size={16} />
                </Link>
              </div>
              <PassTable items={d.recent} />
            </section>

            <div className="chart-grid lower">
              <section className="card">
                <div className="section-head">
                  <h2>Passes by class</h2>
                  <span className="muted small">Last 7 days</span>
                </div>
                {d.byClass.length ? (
                  <ResponsiveContainer width="100%" height={185}>
                    <BarChart data={d.byClass}>
                      <CartesianGrid vertical={false} stroke={gridStroke} />
                      <XAxis dataKey="_id" axisLine={false} tickLine={false} tick={{ fill: axisTickColor, fontSize: 11 }} />
                      <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: axisTickColor, fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Passes" fill="#8756E8" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <Empty title="No class activity yet" />
                )}
              </section>

              <section className="card">
                <div className="section-head">
                  <h2>Frequent gate passes</h2>
                  <span className="muted small">Last 30 days</span>
                </div>
                {d.frequent.length ? (
                  d.frequent.map((p, i) => (
                    <div className="rank-row" key={p._id}>
                      <span className="icon-tile purple" style={{ width: '26px', height: '26px', borderRadius: '8px', fontSize: '11px', fontWeight: 700 }}>{i + 1}</span>
                      <Avatar name={p.name} />
                      <strong>{p.name}</strong>
                      <span className="badge badge-DRAFT">{p.count} passes</span>
                    </div>
                  ))
                ) : (
                  <Empty title="No student trends yet" />
                )}
              </section>
            </div>

            <section className="card">
              <div className="section-head">
                <h2>Late returns</h2>
                <span className="muted small">Returned after expected time · Last 7 days</span>
              </div>
              {d.lateReturns?.length ? (
                <ResponsiveContainer width="100%" height={185}>
                  <BarChart data={d.lateReturns}>
                    <CartesianGrid vertical={false} stroke={gridStroke} />
                    <XAxis dataKey="_id" axisLine={false} tickLine={false} tick={{ fill: axisTickColor, fontSize: 11 }} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: axisTickColor, fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Late returns" fill="#F28A24" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty title="No late returns recorded" description="Completed returns after their expected time will be counted here." />
              )}
            </section>
          </>
        )}
      </DataState>
    </div>
  );
}
