import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Ticket, DoorOpen, CheckCheck, Clock, CheckCircle2, XCircle,
  UserRoundCheck, Siren, Plus, ArrowUpRight, ShieldCheck, CalendarDays, ChevronRight
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip,
  CartesianGrid, BarChart, Bar, Cell, PieChart, Pie
} from 'recharts';
import { can } from '../../../shared/access.mjs';
import { useData } from '../hooks/useData';
import { useAuth } from '../context/AuthContext';
import { PageTitle, DataState, Empty, Avatar } from '../components/UI';
import { PassTable } from '../components/PassTable';

export default function Dashboard() {
  const query = useData('/reports/dashboard');
  const { user } = useAuth();
  const reduceMotion = useReducedMotion();
  const d = query.data;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';

  const metrics = d ? [
    ['Today’s gate passes', d.today, Ticket, 'blue', 'Created today', can(user, 'passes.view') ? '/gatepasses' : null],
    ['Students outside', d.outside, DoorOpen, 'orange', `${d.late} overdue returns`, '/outside'],
    ['Students returned', d.returned, CheckCheck, 'green', 'Passes created today', '/outside'],
    ['Pending approvals', d.pending, Clock, 'gold', 'Passes created today', can(user, 'passes.pending') ? '/pending' : '/gatepasses'],
    ['Approved requests', d.approved, CheckCircle2, 'green', 'Passes created today', can(user, 'passes.view') ? '/gatepasses' : null],
    ['Rejected requests', d.rejected, XCircle, 'red', 'Passes created today', can(user, 'passes.view') ? '/gatepasses' : null],
    ['Visitor passes', d.visitors, UserRoundCheck, 'purple', 'Created today', can(user, 'visitors.view') ? '/visitors' : null],
    ['Emergency passes', d.emergency, Siren, 'orange', 'Created today', can(user, 'passes.view') ? '/gatepasses' : null],
  ] : [];

  return (
    <div className="dashboard-depth">
      <PageTitle
        eyebrow="YOUR CAMPUS, AT A GLANCE"
        title={`Good ${greeting}, ${user.name.split(' ')[0]}.`}
        description="Here’s what’s happening at your school gates today."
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
          <ShieldCheck size={30} />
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
                        <Icon size={19} />
                      </div>
                    </div>
                    <div className="stat-number">{String(value).padStart(2, '0')}</div>
                    <small>
                      <span className={`dot ${color}`} />
                      {note}
                    </small>
                    <ChevronRight size={18} className="stat-chevron" aria-hidden="true" />
                  </>
                );

                return (
                  <motion.div
                    className={`stat-card ${target ? 'stat-card-link' : ''}`}
                    key={label}
                    initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.4, delay: reduceMotion ? 0 : i * 0.045 }}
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
                    <p>A daily view of campus movement</p>
                  </div>
                  <span className="date-chip small">Last 7 days</span>
                </div>
                {d.byDay.length ? (
                  <ResponsiveContainer width="100%" height={245}>
                    <AreaChart data={d.byDay} margin={{ left: -25, right: 15, top: 20 }}>
                      <defs>
                        <linearGradient id="blueArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#496acb" stopOpacity={0.22} />
                          <stop offset="100%" stopColor="#496acb" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="#edf0f5" />
                      <XAxis dataKey="_id" tickFormatter={(v) => v.slice(5)} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Area type="monotone" dataKey="count" name="Gate passes" stroke="#4264bc" strokeWidth={3} fill="url(#blueArea)" />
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
                        <Pie data={d.reasons} dataKey="count" nameKey="_id" innerRadius={52} outerRadius={78} paddingAngle={4}>
                          {d.reasons.map((r, i) => (
                            <Cell key={r._id} fill={['#284d91', '#efbd58', '#75aaa3', '#b5a2d0', '#d08373', '#688fc0', '#c2cddd'][i % 7]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="legend">
                      {d.reasons.map((r) => (
                        <span key={r._id}>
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
                  <ResponsiveContainer width="100%" height={180}>
                    <BarChart data={d.byClass}>
                      <XAxis dataKey="_id" axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#5474b8" radius={[5, 5, 0, 0]} />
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
                      <span>{i + 1}</span>
                      <Avatar name={p.name} />
                      <strong>{p.name}</strong>
                      <span>{p.count} passes</span>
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
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={d.lateReturns}>
                    <XAxis dataKey="_id" axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip />
                    <Bar dataKey="count" name="Late returns" fill="#d4aa62" radius={[5, 5, 0, 0]} />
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
