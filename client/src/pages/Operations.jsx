import StaffPassForm from '../components/StaffPassForm';
import StaffDirectory from '../components/StaffDirectory';
import VisitorPassPrint from '../components/VisitorPassPrint';
import { can, isAdmin, assignedGateFor } from '../../../shared/access.mjs';
import AppLoader from '../components/AppLoader';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  Plus, Download, Search, ArrowUpRight, UserRoundPlus, Trash2, Pencil,
  TicketPlus, Bus, UserPlus, MessageCircle, QrCode, LogIn, LogOut,
  SlidersHorizontal, ScrollText, ShieldCheck, ChevronDown, ChevronUp
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useData, useDebounce } from '../hooks/useData';
import { api, get, post, download } from '../services/api';
import {
  PageTitle, DataState, Table, Empty, Badge, IconButton,
  Modal, Field, Pager, Avatar, act, pretty, time, PhotoUpload
} from '../components/UI';
import { PassTable } from '../components/PassTable';
import { passStatuses } from './Passes';

function useSelectedGate(settings, gate, setGate) {
  useEffect(() => {
    const gates = settings.data?.gates;
    if (gates?.length && !gates.includes(gate)) setGate(gates[0]);
  }, [settings.data, gate, setGate]);
}

function SimpleForm({ fields, onSubmit, submit = 'Save', defaults = {} }) {
  const { register, handleSubmit, watch, setValue, formState: { isSubmitting } } = useForm({ defaultValues: defaults });
  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div className="form-grid">
        {fields.map((f) => (
          <Field key={f.name} label={f.label + (f.required ? ' *' : '')}>
            {f.type === 'photo' ? (
              <PhotoUpload value={watch(f.name)} onChange={(v) => setValue(f.name, v)} />
            ) : f.options ? (
              <select {...register(f.name)} required={f.required}>
                {f.options.map((o) => (
                  <option key={o.value || o} value={o.value || o}>{o.label || pretty(o)}</option>
                ))}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea required={f.required} {...register(f.name)} />
            ) : (
              <input type={f.type || 'text'} required={f.required} minLength={f.minLength} maxLength={f.maxLength} {...register(f.name)} />
            )}
          </Field>
        ))}
      </div>
      <div className="form-footer">
        <button className="button primary" disabled={isSubmitting}>
          {isSubmitting && <AppLoader inline label="Processing…" />}{submit}
        </button>
      </div>
    </form>
  );
}

export function Visitors() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState(null);
  const [gate, setGate] = useState(assignedGateFor(user) || 'Main Gate');
  const settings = useData('/settings');
  const q = useDebounce(search);
  const query = useData(`/visitors?q=${encodeURIComponent(q)}&page=${page}`);
  const canCreate = can(user, 'visitors.create');
  const guard = can(user, 'visitors.move');
  useSelectedGate(settings, gate, setGate);

  const items = query.data?.items || [];

  async function handleCheckAction(p) {
    try {
      await act(() => post(`/visitors/${p._id}/${p.status === 'REQUESTED' ? 'check-in' : 'check-out'}`, { gate }));
      query.reload();
    } catch {}
  }

  async function handleViewQr(p) {
    try {
      setQr(await get(`/visitors/${p._id}/qr`));
    } catch {}
  }

  return (
    <>
      <PageTitle title="Visitor management" description="A welcoming entrance. A complete record of every visit.">
        {canCreate && (
          <button className="button primary" onClick={() => setOpen(true)}>
            <Plus size={17} /> New visitor pass
          </button>
        )}
      </PageTitle>

      <section className="card table-card">
        <div className="filter-bar">
          <div className="search-input">
            <Search size={17} />
            <input
              placeholder="Search visitor name, mobile or pass"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          {guard && (
            <select aria-label="Gate" value={gate} onChange={(e) => setGate(e.target.value)}>
              {(settings.data?.gates || ['Main Gate']).map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          )}
        </div>

        <DataState query={query}>
          {items.length ? (
            <>
              <div className="desktop-table-only">
                <Table headers={['VISITOR', 'PASS NUMBER', 'PURPOSE / HOST', 'EXPECTED EXIT', 'STATUS', 'ACTIONS']}>
                  {items.map((p) => (
                    <tr key={p._id}>
                      <td>
                        <div className="person">
                          <Avatar name={p.name} photo={p.photo} />
                          <div>
                            <strong>{p.name}</strong>
                            <small>{p.mobile}</small>
                          </div>
                        </div>
                      </td>
                      <td className="mono">{p.passNumber}</td>
                      <td>
                        {p.purpose}
                        <small>{p.personToMeet}</small>
                      </td>
                      <td>{time(p.expectedExit)}</td>
                      <td><Badge value={p.status} /></td>
                      <td>
                        <div className="actions">
                          <IconButton
                            icon={QrCode}
                            label={`View QR for ${p.name}`}
                            tooltip="View & print QR badge"
                            tone="purple"
                            onClick={() => handleViewQr(p)}
                          />
                          {guard && p.status !== 'CHECKED_OUT' && (
                            <IconButton
                              icon={p.status === 'REQUESTED' ? LogIn : LogOut}
                              label={`${p.status === 'REQUESTED' ? 'Check in' : 'Check out'} ${p.name}`}
                              tooltip={p.status === 'REQUESTED' ? 'Check in visitor' : 'Check out visitor'}
                              tone={p.status === 'REQUESTED' ? 'green' : 'teal'}
                              onClick={() => handleCheckAction(p)}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>

              <div className="mobile-card-list">
                {items.map((p) => (
                  <article className="mobile-data-card" key={p._id}>
                    <div className="mobile-data-card-top">
                      <div className="person">
                        <Avatar name={p.name} photo={p.photo} />
                        <div>
                          <strong>{p.name}</strong>
                          <small>{p.mobile}</small>
                        </div>
                      </div>
                      <Badge value={p.status} />
                    </div>
                    <div className="mobile-data-card-meta">
                      <div>
                        <span>Pass number</span>
                        <strong className="mono">{p.passNumber}</strong>
                      </div>
                      <div>
                        <span>Expected exit</span>
                        <strong>{time(p.expectedExit)}</strong>
                      </div>
                      <div>
                        <span>Purpose</span>
                        <strong>{p.purpose}</strong>
                      </div>
                      <div>
                        <span>Host</span>
                        <strong>{p.personToMeet}</strong>
                      </div>
                    </div>
                    <div className="mobile-data-card-actions">
                      <IconButton icon={QrCode} label={`View QR for ${p.name}`} tooltip="View QR" tone="purple" onClick={() => handleViewQr(p)} />
                      {guard && p.status !== 'CHECKED_OUT' && (
                        <button type="button" className="button secondary small" onClick={() => handleCheckAction(p)}>
                          {p.status === 'REQUESTED' ? <LogIn size={14} /> : <LogOut size={14} />}
                          {p.status === 'REQUESTED' ? 'Check in' : 'Check out'}
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <Empty title="No visitors recorded" />
          )}
          <Pager page={page} total={query.data?.total} onChange={setPage} />
        </DataState>
      </section>

      {open && (
        <Modal title="Create visitor pass" onClose={() => setOpen(false)}>
          <SimpleForm
            fields={[
              { name: 'name', label: 'Visitor name', required: true },
              { name: 'mobile', label: 'Mobile with country code', required: true },
              { name: 'photo', label: 'Visitor photo (optional)', type: 'photo' },
              { name: 'idType', label: 'ID type' },
              { name: 'idLastFour', label: 'ID last four digits only', maxLength: 4 },
              { name: 'purpose', label: 'Purpose', required: true },
              { name: 'personToMeet', label: 'Person to meet', required: true },
              { name: 'department', label: 'Department' },
              { name: 'expectedExit', label: 'Expected exit', type: 'datetime-local', required: true },
              { name: 'vehicleNumber', label: 'Vehicle number' },
            ]}
            onSubmit={async (values) => {
              try {
                const data = await act(() =>
                  post('/visitors', { ...values, expectedExit: new Date(values.expectedExit).toISOString() }),
                );
                setOpen(false);
                setQr({ pass: data.pass, image: data.qr });
                query.reload();
              } catch {}
            }}
          />
        </Modal>
      )}

      {qr && (
        <VisitorPassPrint pass={qr.pass} image={qr.image} schoolName={settings.data?.schoolName} onClose={() => setQr(null)} />
      )}
    </>
  );
}

export function Staff() {
  const { user } = useAuth();
  const canManageStaff = isAdmin(user) || can(user, 'staff.manage');
  const users = useData(canManageStaff ? '/users' : null);
  const directory = useData(canManageStaff ? '/staff-directory' : null);
  const settings = useData('/settings');
  const [open, setOpen] = useState(false);
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [printPass, setPrintPass] = useState(null);
  const [syncing, setSyncing] = useState(false);

  async function handleSyncBusStaff() {
    setSyncing(true);
    try {
      await act(() => api.post('/staff-directory/sync-bus-staff'), 'Bus staff synced successfully');
      directory?.reload?.();
    } catch {} finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <div className="staff-page-topbar">
        {can(user, 'staff.request') && (
          <IconButton
            icon={TicketPlus}
            size={20}
            label="Create staff gate pass"
            tooltip="Create gate pass"
            tone="blue"
            className="top-action-btn top-btn-pass"
            onClick={() => setOpen(true)}
          />
        )}
        {canManageStaff && (
          <IconButton
            icon={Bus}
            size={20}
            label="Sync bus staff"
            tooltip={syncing ? 'Syncing bus staff…' : 'Sync bus staff'}
            tone="teal"
            disabled={syncing}
            className={`top-action-btn top-btn-sync ${syncing ? 'spin' : ''}`}
            onClick={handleSyncBusStaff}
          />
        )}
        {canManageStaff && (
          <IconButton
            icon={UserPlus}
            size={20}
            label="Add new staff"
            tooltip="Add new staff"
            tone="green"
            className="top-action-btn top-btn-add"
            onClick={() => setAddStaffOpen(true)}
          />
        )}
      </div>

      {canManageStaff && (
        <StaffDirectory
          query={directory}
          createOpen={addStaffOpen}
          setCreateOpen={setAddStaffOpen}
          onRequest={can(user, 'staff.request') ? (s) => setOpen({ staff: s._id, department: s.designation || s.staffRole || '' }) : null}
        />
      )}

      {open && (
        <Modal title="Create staff gate pass" onClose={() => setOpen(false)}>
          <StaffPassForm
            selfId={user._id}
            defaults={typeof open === 'object' ? open : {}}
            staffOptions={[
              ...(directory.data?.items || []),
              ...(users.data?.items || []).filter((u) => !directory.data?.items.some((s) => s.employeeId === u.employeeId)),
            ]
              .filter((u) => u.active)
              .map((u) => ({
                value: u._id,
                label: `${u.name} · ${u.employeeId}${u.hasPassToday ? ' (Pass generated today)' : ''}`,
                disabled: !!u.hasPassToday,
              }))}
            chooseStaff={canManageStaff}
            onSubmit={async (values) => {
              try {
                const created = await act(() =>
                  post('/staff-passes', {
                    ...values,
                    staff: canManageStaff ? values.staff : user._id,
                    expectedReturn: values.expectedReturn ? new Date(values.expectedReturn).toISOString() : null,
                  }),
                );
                setOpen(false);
                directory?.reload?.();
                setPrintPass(await get(`/staff-passes/${created._id}/print`));
              } catch {}
            }}
          />
        </Modal>
      )}

      {printPass && (
        <VisitorPassPrint
          kind="staff"
          pass={printPass}
          image={printPass?.image || printPass?.qrImage}
          schoolName={settings.data?.schoolName}
          onClose={() => setPrintPass(null)}
        />
      )}
    </>
  );
}

export function Logs({ notifications = false }) {
  const [page, setPage] = useState(1);
  const [audit, setAudit] = useState(false);
  const { user } = useAuth();
  const query = useData(`/${notifications ? 'notifications' : audit ? 'audit-logs' : 'gate-logs'}?page=${page}`);
  const items = query.data?.items || [];

  return (
    <>
      <PageTitle
        title={notifications ? 'Notifications' : 'Gate & audit logs'}
        description={
          notifications
            ? 'Provider submission status for school notifications. Sent means accepted by the provider, not confirmed delivery.'
            : 'A permanent record of approvals, scans and campus movement.'
        }
      >
        {!notifications && can(user, 'audit.view') && (
          <button
            className="button secondary"
            onClick={() => {
              setAudit(!audit);
              setPage(1);
            }}
          >
            {audit ? <ScrollText size={16} /> : <ShieldCheck size={16} />}
            {audit ? 'View gate events' : 'View audit history'}
          </button>
        )}
      </PageTitle>

      <section className="card table-card">
        <DataState query={query}>
          {items.length ? (
            <>
              <div className="desktop-table-only">
                <Table
                  headers={
                    notifications
                      ? ['EVENT', 'RECIPIENT', 'PROVIDER', 'STATUS', 'TIME']
                      : ['EVENT', 'PERFORMED BY', 'GATE / DETAIL', 'TIME']
                  }
                >
                  {items.map((n) => (
                    <tr key={n._id}>
                      {notifications ? (
                        <>
                          <td>{pretty(n.event)}</td>
                          <td>{n.recipient}</td>
                          <td>
                            {n.provider}
                            <small>{n.error || n.providerMessageId}</small>
                          </td>
                          <td><Badge value={n.status} /></td>
                        </>
                      ) : (
                        <>
                          <td><Badge value={n.eventType || n.action} /></td>
                          <td>{n.performedBy?.name || 'System / parent'}</td>
                          <td>
                            {n.gate || n.details?.entityType || '—'}
                            <small>{n.entityId || n.gatePassId}</small>
                          </td>
                        </>
                      )}
                      <td>{time(n.timestamp || n.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>

              <div className="mobile-card-list">
                {items.map((n) => (
                  <article className="mobile-data-card" key={n._id}>
                    <div className="mobile-data-card-top">
                      <div>
                        <strong>{notifications ? pretty(n.event) : pretty(n.eventType || n.action)}</strong>
                        <small>{time(n.timestamp || n.createdAt)}</small>
                      </div>
                      <Badge value={notifications ? n.status : n.eventType || n.action} />
                    </div>
                    <div className="mobile-data-card-meta">
                      {notifications ? (
                        <>
                          <div><span>Recipient</span><strong>{n.recipient}</strong></div>
                          <div><span>Provider</span><strong>{n.provider}</strong></div>
                          {(n.error || n.providerMessageId) && (
                            <div style={{ gridColumn: '1 / -1' }}>
                              <span>Detail</span>
                              <strong>{n.error || n.providerMessageId}</strong>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <div><span>Performed by</span><strong>{n.performedBy?.name || 'System / parent'}</strong></div>
                          <div><span>Gate / target</span><strong>{n.gate || n.details?.entityType || '—'}</strong></div>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <Empty title={notifications ? 'No notifications yet' : 'No activity recorded yet'} />
          )}
          <Pager page={page} total={query.data?.total} limit={50} onChange={setPage} />
        </DataState>
      </section>
    </>
  );
}

export function Reports() {
  const { user } = useAuth();
  const [studentSearch, setStudentSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(true);
  const studentTerm = useDebounce(studentSearch);
  const studentOptions = useData(
    studentTerm.trim() ? `/students?q=${encodeURIComponent(studentTerm.trim())}` : null,
    { keepPrevious: true },
  );
  const [filters, setFilters] = useState({
    kind: 'gatepasses',
    from: '',
    to: '',
    className: '',
    section: '',
    status: '',
    reason: '',
    createdBy: '',
    student: '',
    pendingReturn: '',
    emergency: '',
  });
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const query = useData(`/reports?${qs}`);
  const users = useData(isAdmin(user) ? '/users' : null);
  const set = (key, value) => {
    if (key === 'kind') setStudentSearch('');
    setFilters((f) =>
      key === 'kind'
        ? { ...f, kind: value, status: '', reason: '', student: '', className: '', section: '', emergency: '', pendingReturn: '' }
        : { ...f, [key]: value },
    );
  };
  const activeFilterCount = Object.entries(filters).filter(([k, v]) => k !== 'kind' && Boolean(v)).length;
  const items = query.data?.items || [];

  return (
    <>
      <PageTitle title="Reports & insights" description="Filter operational records and export them for school administration.">
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
          >
            <SlidersHorizontal size={16} />
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            {filtersOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {['csv', 'xlsx', 'pdf'].map((format) => (
            <button
              className="button secondary"
              key={format}
              title={`Export ${format.toUpperCase()} report`}
              onClick={() => act(() => download(`/reports?${qs}&format=${format}`, `srps-report.${format}`), 'Report downloaded').catch(() => {})}
            >
              <Download size={16} />
              {format.toUpperCase()}
            </button>
          ))}
        </div>
      </PageTitle>

      {filtersOpen && (
        <section className="card">
          <div className="report-filters">
            <Field label="Report">
              <select value={filters.kind} onChange={(e) => set('kind', e.target.value)}>
                <option value="gatepasses">Student gate passes</option>
                <option value="visitors">Visitors</option>
                <option value="staff">Staff movement</option>
              </select>
            </Field>
            {filters.kind === 'gatepasses' && (
              <Field label="Student search">
                <input placeholder="Name or admission number" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
              </Field>
            )}
            {filters.kind === 'gatepasses' && (
              <Field label="Student">
                <select value={filters.student} onChange={(e) => set('student', e.target.value)}>
                  <option value="">All students</option>
                  {studentOptions.data?.items.map((s) => (
                    <option key={s._id} value={s._id}>{s.name} · {s.admissionNumber}</option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="From date"><input type="date" value={filters.from} onChange={(e) => set('from', e.target.value)} /></Field>
            <Field label="To date"><input type="date" value={filters.to} onChange={(e) => set('to', e.target.value)} /></Field>
            {filters.kind === 'gatepasses' && <Field label="Class"><input value={filters.className} onChange={(e) => set('className', e.target.value)} /></Field>}
            {filters.kind === 'gatepasses' && <Field label="Section"><input value={filters.section} onChange={(e) => set('section', e.target.value)} /></Field>}
            <Field label="Status">
              <select value={filters.status} onChange={(e) => set('status', e.target.value)}>
                <option value="">All statuses</option>
                {(filters.kind === 'visitors'
                  ? ['REQUESTED', 'CHECKED_IN', 'CHECKED_OUT']
                  : filters.kind === 'staff'
                    ? ['REQUESTED', 'APPROVED', 'EXITED', 'RETURNED']
                    : passStatuses
                ).map((s) => (
                  <option key={s} value={s}>{pretty(s)}</option>
                ))}
              </select>
            </Field>
            {filters.kind === 'gatepasses' && (
              <Field label="Reason">
                <select value={filters.reason} onChange={(e) => set('reason', e.target.value)}>
                  <option value="">All reasons</option>
                  {['EARLY_LEAVE', 'SHORT_LEAVE', 'MEDICAL', 'EMERGENCY', 'PARENT_REQUEST', 'SCHOOL_WORK', 'OTHER'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Created by">
              <select value={filters.createdBy} onChange={(e) => set('createdBy', e.target.value)}>
                <option value="">All staff</option>
                {users.data?.items.map((u) => (
                  <option value={u._id} key={u._id}>{u.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Movement view">
              <select value={filters.pendingReturn} onChange={(e) => set('pendingReturn', e.target.value)}>
                <option value="">All movements</option>
                <option value="true">{filters.kind === 'visitors' ? 'Visitors on campus' : 'Pending return'}</option>
              </select>
            </Field>
            {filters.kind === 'gatepasses' && (
              <Field label="Emergency">
                <select value={filters.emergency} onChange={(e) => set('emergency', e.target.value)}>
                  <option value="">All passes</option>
                  <option value="true">Emergency only</option>
                </select>
              </Field>
            )}
          </div>
          <p className="small muted">Dates use school time (Asia/Kolkata). Reports are limited to 5,000 records; narrow the date range for larger datasets.</p>
        </section>
      )}

      <section className="card table-card">
        <DataState query={query}>
          {filters.kind === 'gatepasses' ? (
            <PassTable items={items} />
          ) : items.length ? (
            <>
              <div className="desktop-table-only">
                <Table headers={['PASS', 'NAME', 'STATUS', 'REASON', 'CREATED']}>
                  {items.map((p) => (
                    <tr key={p._id}>
                      <td className="mono">{p.passNumber}</td>
                      <td>{p.name || p.staff?.name}</td>
                      <td><Badge value={p.status} /></td>
                      <td>{p.reason || p.purpose}</td>
                      <td>{time(p.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className="mobile-card-list">
                {items.map((p) => (
                  <article className="mobile-data-card" key={p._id}>
                    <div className="mobile-data-card-top">
                      <div>
                        <strong>{p.name || p.staff?.name}</strong>
                        <small className="mono">{p.passNumber}</small>
                      </div>
                      <Badge value={p.status} />
                    </div>
                    <div className="mobile-data-card-meta">
                      <div><span>Reason</span><strong>{p.reason || p.purpose || '—'}</strong></div>
                      <div><span>Created</span><strong>{time(p.createdAt)}</strong></div>
                    </div>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <Empty />
          )}
        </DataState>
      </section>
    </>
  );
}

export function Settings() {
  const query = useData('/settings');
  return (
    <>
      <PageTitle title="School settings" description="Configure the identity and operating rules of your campus." />
      <DataState query={query}>
        {query.data && (
          <section className="card settings-card" key={query.data.updatedAt}>
            <SettingsForm data={query.data} reload={query.reload} />
          </section>
        )}
      </DataState>
    </>
  );
}

export function BusStaff() {
  const query = useData('/bus-staff');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const rawItems = query.data?.items || [];
  const qLower = search.trim().toLowerCase();

  const scoreDriver = (d) => {
    if (!qLower) return 0;
    const bus = String(d.busNumber || '').toLowerCase();
    const sid = String(d.staffId || '').toLowerCase();
    const nm = String(d.driverName || '').toLowerCase();
    if (bus === qLower || sid === qLower) return 5;
    if (bus.startsWith(qLower) || sid.startsWith(qLower)) return 4;
    if (nm === qLower) return 3;
    if (nm.startsWith(qLower)) return 2;
    return 1;
  };

  const items = !qLower
    ? rawItems
    : rawItems
        .filter((d) => [d.staffId, d.driverName, d.busNumber, d.mobile, d.whatsappNumber, d.email].some((v) => String(v || '').toLowerCase().includes(qLower)))
        .sort((a, b) => scoreDriver(b) - scoreDriver(a));
  const paginated = items.slice((page - 1) * limit, page * limit);

  async function save(values) {
    setSaving(true);
    try {
      await act(() => (editing?._id ? api.put(`/bus-staff/${editing._id}`, values) : post('/bus-staff', values)), editing?._id ? 'Bus staff updated' : 'Bus staff added');
      setEditing(null);
      query.reload();
    } catch {} finally {
      setSaving(false);
    }
  }

  async function remove(staff) {
    if (!window.confirm(`Remove ${staff.driverName} (Bus ${staff.busNumber})?`)) return;
    try {
      await act(() => api.delete(`/bus-staff/${staff._id}`), 'Bus staff removed');
      query.reload();
    } catch {}
  }

  return (
    <>
      <PageTitle
        title="Bus staff directory"
        description="Manage driver contacts and bus details. Exit email and WhatsApp notifications are sent after a gate pass exit is recorded."
      >
        <button className="button primary" onClick={() => setEditing({})}>
          <UserRoundPlus size={16} /> Add bus staff
        </button>
      </PageTitle>

      <section className="card table-card">
        <div className="filter-bar">
          <div className="search-input">
            <Search size={17} />
            <input
              placeholder="Search bus no., staff ID, driver name or mobile"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        <DataState query={query}>
          {items.length ? (
            <>
              <div className="desktop-table-only">
                <Table headers={['PHOTO', 'STAFF ID', 'NAME', 'BUS NO.', 'MOBILE', 'EMAIL', 'WHATSAPP', 'ACTIONS']}>
                  {paginated.map((staff) => (
                    <tr key={staff._id}>
                      <td><Avatar name={staff.driverName} photo={staff.photo} /></td>
                      <td className="mono">{staff.staffId || '—'}</td>
                      <td>{staff.driverName}</td>
                      <td>{staff.busNumber}</td>
                      <td>{staff.mobile || '—'}</td>
                      <td>{staff.email || '—'}</td>
                      <td>
                        <Badge value={staff.whatsappEnabled !== false ? 'ACTIVE' : 'INACTIVE'} />
                        {staff.whatsappEnabled !== false && (
                          <small style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '3px' }}>
                            <MessageCircle size={11} />
                            {staff.whatsappNumber || staff.mobile || 'No mobile'}
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="actions">
                          <IconButton icon={Pencil} size={16} label={`Edit ${staff.driverName}`} tooltip="Edit driver" tone="purple" onClick={() => setEditing(staff)} />
                          <IconButton icon={Trash2} size={16} label={`Remove ${staff.driverName}`} tooltip="Remove driver" tone="red" onClick={() => remove(staff)} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>

              <div className="mobile-card-list">
                {paginated.map((staff) => (
                  <article className="mobile-data-card" key={staff._id}>
                    <div className="mobile-data-card-top">
                      <div className="person">
                        <Avatar name={staff.driverName} photo={staff.photo} />
                        <div>
                          <strong>{staff.driverName}</strong>
                          <small>Bus {staff.busNumber} · ID {staff.staffId || '—'}</small>
                        </div>
                      </div>
                      <Badge value={staff.whatsappEnabled !== false ? 'ACTIVE' : 'INACTIVE'} />
                    </div>
                    <div className="mobile-data-card-meta">
                      <div><span>Mobile</span><strong>{staff.mobile || '—'}</strong></div>
                      <div><span>WhatsApp</span><strong>{staff.whatsappEnabled !== false ? (staff.whatsappNumber || staff.mobile || 'No mobile') : 'Disabled'}</strong></div>
                    </div>
                    <div className="mobile-data-card-actions">
                      <IconButton icon={Pencil} size={16} label={`Edit ${staff.driverName}`} tooltip="Edit driver" tone="purple" onClick={() => setEditing(staff)} />
                      <IconButton icon={Trash2} size={16} label={`Remove ${staff.driverName}`} tooltip="Remove driver" tone="red" onClick={() => remove(staff)} />
                    </div>
                  </article>
                ))}
              </div>
              <Pager page={page} total={items.length} limit={limit} onChange={setPage} />
            </>
          ) : (
            <Empty
              title={qLower ? 'No matching bus staff' : 'No bus staff added'}
              description={qLower ? 'Try a different bus number, staff ID or driver name.' : 'Add a bus staff member to enable bus selection and exit notifications.'}
            />
          )}
        </DataState>
      </section>

      {editing && (
        <Modal title={editing._id ? 'Edit bus staff' : 'Add bus staff'} onClose={() => setEditing(null)}>
          <BusStaffForm staff={editing._id ? editing : null} saving={saving} onSubmit={save} onCancel={() => setEditing(null)} />
        </Modal>
      )}
    </>
  );
}

function BusStaffForm({ staff, saving, onSubmit, onCancel }) {
  const { register, handleSubmit, watch, setValue, formState: { isSubmitting } } = useForm({
    defaultValues: {
      staffId: staff?.staffId || '',
      driverName: staff?.driverName || '',
      busNumber: staff?.busNumber || '',
      mobile: staff?.mobile || '',
      whatsappNumber: staff?.whatsappNumber || '',
      whatsappEnabled: staff ? staff.whatsappEnabled !== false : true,
      email: staff?.email || '',
      photo: staff?.photo || '',
    },
  });
  const whatsappEnabled = watch('whatsappEnabled');
  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <PhotoUpload value={watch('photo')} onChange={(value) => setValue('photo', value)} />
      <div className="form-grid">
        <Field label="Staff ID *"><input required maxLength={40} {...register('staffId', { required: true })} /></Field>
        <Field label="Name *"><input required maxLength={100} {...register('driverName', { required: true })} /></Field>
        <Field label="Bus number *"><input required maxLength={40} {...register('busNumber', { required: true })} /></Field>
        <Field label="Mobile *"><input required type="tel" placeholder="+919876543210" {...register('mobile', { required: true })} /></Field>
        <Field label="Email *"><input required type="email" maxLength={254} {...register('email', { required: true })} /></Field>
        <Field label="WhatsApp number (optional)"><input type="tel" disabled={!whatsappEnabled} placeholder="Leave blank to use Mobile" {...register('whatsappNumber')} /></Field>
      </div>
      <label className="checkbox" style={{ marginTop: '10px' }}>
        <input type="checkbox" {...register('whatsappEnabled')} /> Send WhatsApp exit notifications to this driver (using WhatsApp number above, or Mobile if blank)
      </label>
      <div className="form-footer">
        <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
        <button className="button primary" disabled={saving || isSubmitting}>
          {(saving || isSubmitting) && <AppLoader inline label="Saving…" />}
          {staff ? 'Save changes' : 'Add bus staff'}
        </button>
      </div>
    </form>
  );
}

function SettingsForm({ data, reload }) {
  const { register, handleSubmit, setValue, watch, formState: { isSubmitting } } = useForm({
    defaultValues: {
      ...data,
      otpExpiryMinutes: Math.min(5, data.otpExpiryMinutes || 5),
      gates: data.gates?.join('\n'),
      busDriverWhatsApp: {
        enabled: !!data.busDriverWhatsApp?.enabled,
        templateName: data.busDriverWhatsApp?.templateName || '',
        language: data.busDriverWhatsApp?.language || 'en',
        headerImageUrl: data.busDriverWhatsApp?.headerImageUrl || '',
      },
      parentExitWhatsApp: {
        enabled: !!data.parentExitWhatsApp?.enabled,
        templateName: data.parentExitWhatsApp?.templateName || '',
        language: data.parentExitWhatsApp?.language || 'en',
        headerImageUrl: data.parentExitWhatsApp?.headerImageUrl || '',
      },
    },
  });

  return (
    <form
      onSubmit={handleSubmit(async (v) => {
        const body = {
          schoolName: v.schoolName,
          address: v.address,
          logo: v.logo || '',
          gates: v.gates.split('\n').map((s) => s.trim()).filter(Boolean),
          validityHours: Number(v.validityHours),
          otpExpiryMinutes: Number(v.otpExpiryMinutes),
          emergencyEnabled: v.emergencyEnabled,
          requireParent: true,
          notificationTemplates: {
            requested: v.notificationTemplates?.requested || '',
            approved: v.notificationTemplates?.approved || '',
            exited: v.notificationTemplates?.exited || '',
            returned: v.notificationTemplates?.returned || '',
          },
          busDriverWhatsApp: {
            enabled: Boolean(v.busDriverWhatsApp?.enabled),
            templateName: v.busDriverWhatsApp?.templateName?.trim() || '',
            language: v.busDriverWhatsApp?.language?.trim() || 'en',
            headerImageUrl: v.busDriverWhatsApp?.headerImageUrl?.trim() || '',
          },
          parentExitWhatsApp: {
            enabled: Boolean(v.parentExitWhatsApp?.enabled),
            templateName: v.parentExitWhatsApp?.templateName?.trim() || '',
            language: v.parentExitWhatsApp?.language?.trim() || 'en',
            headerImageUrl: v.parentExitWhatsApp?.headerImageUrl?.trim() || '',
          },
        };
        try {
          await act(() => api.put('/settings', body));
          reload();
        } catch {}
      })}
    >
      <h2>School identity</h2>
      <PhotoUpload value={watch('logo')} onChange={(v) => setValue('logo', v)} />
      <Field label="School name"><input required {...register('schoolName')} /></Field>
      <Field label="Address"><textarea required {...register('address')} /></Field>
      <div className="form-grid">
        <Field label="Gate names (one per line)"><textarea required rows={4} {...register('gates')} /></Field>
        <div>
          <Field label="Pass validity after requested exit (hours)"><input type="number" min={1} max={24} required {...register('validityHours')} /></Field>
          <Field label="OTP expiry (minutes; maximum 5)"><input type="number" min={1} max={5} required {...register('otpExpiryMinutes')} /></Field>
        </div>
      </div>
      <label className="checkbox"><input type="checkbox" {...register('emergencyEnabled')} /> Allow recorded administrator emergency overrides</label>
      <div className="note">Parent verification and administrator approval are mandatory for regular student passes.</div>

      <h2>OTP verification</h2>
      <p>SMS (APITxT): <strong>{data.otpChannels?.sms ? 'Configured' : 'Not configured'}</strong> · Email: <strong>{data.otpChannels?.email ? 'Configured' : 'Not configured'}</strong></p>
      <p className="muted">Set APITXT_AUTH_KEY and optional APITXT_TEMPLATE_ID in the server environment, then restart the server.</p>

      <h2>WhatsApp integration</h2>
      <p>Provider: <strong>{data.whatsappProvider}</strong> · {data.whatsappConfigured ? 'Credentials configured' : 'Not configured'}</p>
      <p className="muted">Provider endpoints and secret credentials are managed in the server environment. Delivery request results appear in Notifications.</p>

      <h2>Parent exit WhatsApp alerts (APITxT)</h2>
      <p>APITxT WhatsApp: <strong>{data.apitxtWhatsAppConfigured ? 'Configured' : 'Not configured'}</strong></p>
      <label className="checkbox"><input type="checkbox" {...register('parentExitWhatsApp.enabled')} /> Send WhatsApp alert to parent on student campus exit</label>
      <div className="form-grid">
        <Field label="Parent exit template name"><input maxLength={100} placeholder="e.g. srps_parent_student_exit" {...register('parentExitWhatsApp.templateName')} /></Field>
        <Field label="Template language"><input maxLength={20} placeholder="en, en_US or hi" {...register('parentExitWhatsApp.language')} /></Field>
      </div>
      <Field label="Header image URL (optional — upload banner if template uses Image header)">
        <PhotoUpload value={watch('parentExitWhatsApp.headerImageUrl')} onChange={(v) => setValue('parentExitWhatsApp.headerImageUrl', v)} />
        <input type="url" placeholder="https://res.cloudinary.com/..." {...register('parentExitWhatsApp.headerImageUrl')} />
      </Field>
      <p className="small muted">Template body parameters sent on exit: {'{{1}} Student Name, {{2}} Class-Section, {{3}} Accompanying Person, {{4}} Exit Time & Gate, {{5}} Pass No. & Reason'}.</p>

      <h2>Bus driver WhatsApp alerts (APITxT)</h2>
      <p>APITxT WhatsApp: <strong>{data.apitxtWhatsAppConfigured ? 'Configured' : 'Not configured'}</strong></p>
      <label className="checkbox"><input type="checkbox" {...register('busDriverWhatsApp.enabled')} /> Enable WhatsApp exit notifications for bus drivers</label>
      <div className="form-grid">
        <Field label="APITxT template name"><input maxLength={100} placeholder="e.g. srps_bus_driver_exit" {...register('busDriverWhatsApp.templateName')} /></Field>
        <Field label="Template language"><input maxLength={20} placeholder="en or en_US" {...register('busDriverWhatsApp.language')} /></Field>
      </div>
      <Field label="Driver alert header image URL (optional)">
        <PhotoUpload value={watch('busDriverWhatsApp.headerImageUrl')} onChange={(v) => setValue('busDriverWhatsApp.headerImageUrl', v)} />
        <input type="url" placeholder="https://res.cloudinary.com/..." {...register('busDriverWhatsApp.headerImageUrl')} />
      </Field>
      <p className="small muted">Template body parameters sent on exit: {'{{1}} Student Name, {{2}} Class-Section, {{3}} Bus No., {{4}} Village, {{5}} Exit Time & Gate, {{6}} Pass No. & Reason'}.</p>

      <h2>Notification templates</h2>
      <p className="small muted">Supported fields: {'{{studentName}}, {{classSection}}, {{passNumber}}, {{reason}}, {{exitTime}}, {{schoolName}}'}. Leave blank for the school default. Secure links are appended by the server.</p>
      {['requested', 'approved', 'exited', 'returned'].map((key) => (
        <Field key={key} label={pretty(key)}>
          <textarea maxLength={500} {...register(`notificationTemplates.${key}`)} />
        </Field>
      ))}
      <div className="form-footer">
        <button className="button primary" disabled={isSubmitting}>
          {isSubmitting && <AppLoader inline label="Processing…" />}Save settings
        </button>
      </div>
    </form>
  );
}

export function GlobalSearch() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const q = encodeURIComponent(params.get('q') || '');
  const students = useData(`/students?q=${q}`);
  const passes = useData(can(user, 'passes.view') ? `/gatepasses?q=${q}` : null);
  const visitors = useData(can(user, 'visitors.view') ? `/visitors?q=${q}` : null);

  return (
    <>
      <PageTitle title="Search results" description={`Results for “${params.get('q') || ''}”`} />
      <section className="card">
        <h2>Students</h2>
        <DataState query={students}>
          {students.data?.items.length ? (
            students.data.items.map((s) => (
              <Link className="rank-row" key={s._id} to={can(user, 'passes.create') ? `/gatepasses/new?student=${s._id}` : '/students'}>
                <Avatar name={s.name} photo={s.photo} />
                <strong>{s.name}</strong>
                <span>{s.admissionNumber} · {s.className}-{s.section}</span>
                <ArrowUpRight size={17} />
              </Link>
            ))
          ) : (
            <Empty title="No students match" />
          )}
        </DataState>
      </section>
      <section className="card table-card">
        <div className="section-head"><h2>Gate passes</h2></div>
        <DataState query={passes}><PassTable items={passes.data?.items} /></DataState>
      </section>
      {can(user, 'visitors.view') && (
        <section className="card">
          <h2>Visitors</h2>
          <DataState query={visitors}>
            {visitors.data?.items.length ? (
              visitors.data.items.map((v) => (
                <Link className="rank-row" key={v._id} to="/visitors">
                  <strong>{v.name}</strong>
                  <span>{v.mobile}</span>
                  <Badge value={v.status} />
                </Link>
              ))
            ) : (
              <Empty title="No visitors match" />
            )}
          </DataState>
        </section>
      )}
    </>
  );
}
