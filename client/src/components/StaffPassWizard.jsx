import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, CheckCircle2, Printer, QrCode, BriefcaseBusiness, ArrowLeft } from 'lucide-react';
import { can } from '../../../shared/access.mjs';
import { useAuth } from '../context/AuthContext';
import { useData } from '../hooks/useData';
import { get, post } from '../services/api';
import StaffPassForm from './StaffPassForm';
import VisitorPassPrint from './VisitorPassPrint';
import { Avatar, Badge, Empty, act } from './UI';
import AppLoader from './AppLoader';
import crest from '../assets/logo.jpeg';

export default function StaffPassWizard() {
  const { user } = useAuth();
  const canManageStaff = ['ADMIN', 'SUPER_ADMIN'].includes(user?.role) || can(user, 'staff.manage');
  const directory = useData(canManageStaff ? '/staff-directory' : null);
  const users = useData(can(user, 'users.manage') || can(user, 'staff.manage') ? '/users' : null);
  const settings = useData('/settings');

  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [createdPass, setCreatedPass] = useState(null);
  const [printPass, setPrintPass] = useState(null);

  // Merge active staff from directory + user accounts (deduplicated by employeeId).
  const allStaff = useMemo(() => {
    if (!canManageStaff) {
      return user ? [{
        _id: user._id,
        name: user.name,
        employeeId: user.employeeId || '',
        department: user.department || '',
        designation: user.role || '',
        mobile: user.mobile || '',
        email: user.email || '',
        photo: user.photo || '',
        hasPassToday: false,
        active: true,
      }] : [];
    }
    const dirItems = directory.data?.items || [];
    const seenIds = new Set(dirItems.map((s) => String(s.employeeId || '').trim().toLowerCase()).filter(Boolean));
    const userExtras = (users.data?.items || []).filter((u) => {
      const emp = String(u.employeeId || '').trim().toLowerCase();
      return !emp || !seenIds.has(emp);
    });
    return [...dirItems, ...userExtras]
      .filter((s) => s.active !== false)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [canManageStaff, directory.data, users.data, user]);

  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allStaff.slice(0, 8);
    const tokens = q.split(/\s+/).filter(Boolean);
    return allStaff
      .filter((s) => {
        const hay = [
          s.name,
          s.employeeId,
          s.department,
          s.designation,
          s.staffRole,
          s.mobile,
          s.email,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => {
        const ae = String(a.employeeId || '').toLowerCase();
        const be = String(b.employeeId || '').toLowerCase();
        const an = String(a.name || '').toLowerCase();
        const bn = String(b.name || '').toLowerCase();
        const score = (e, n) => (e === q ? 100 : e.startsWith(q) ? 80 : n.startsWith(q) ? 60 : n.includes(q) ? 40 : 10);
        return score(be, bn) - score(ae, an);
      })
      .slice(0, 20);
  }, [allStaff, search]);

  const loading = canManageStaff && (directory.loading || users.loading);
  const effectiveSelected = canManageStaff ? selected : allStaff[0] || null;

  async function handleCreateStaffPass(values) {
    const created = await act(
      () => post('/staff-passes', { ...values, staff: effectiveSelected._id }),
      'Staff gate pass verified & ready for exit!'
    );
    setCreatedPass(created);
    directory.reload?.();
    users.reload?.();
    try {
      const printable = await get(`/staff-passes/${created._id}/print`);
      setPrintPass(printable);
    } catch {
      // Pass created; printable QR can be viewed from Staff Movement.
    }
  }

  return (
    <div className="form-layout">
      <section className="card">
        {createdPass ? (
          <div className="wizard-stage-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 18, flexWrap: 'wrap' }}>
              <span className="icon-tile green" style={{ width: 44, height: 44, borderRadius: '50%' }}>
                <CheckCircle2 size={24} />
              </span>
              <div>
                <h2 style={{ fontSize: 18, margin: 0 }}>Staff Gate Pass Verified &amp; Ready</h2>
                <p className="muted" style={{ fontSize: 12, margin: '2px 0 0' }}>
                  OTP verified — Pass ID: <strong className="mono">{createdPass.passNumber}</strong> · Ready to scan &amp; exit
                </p>
              </div>
              <div style={{ marginLeft: 'auto' }}>
                <Badge value={createdPass.status || 'APPROVED'} />
              </div>
            </div>

            <div className="wizard-summary-box" style={{ gridTemplateColumns: printPass?.image ? '170px 1fr' : '1fr' }}>
              {printPass?.image && (
                <div style={{ textAlign: 'center', background: '#fff', padding: 12, borderRadius: 12, border: '1px solid var(--srps-border)' }}>
                  <img src={printPass.image} alt="Staff Gate Pass QR" style={{ width: 135, height: 135, display: 'block', margin: '0 auto' }} />
                  <small style={{ fontSize: 10, color: '#394c68', display: 'block', marginTop: 6, fontWeight: 600 }}>OFFICIAL QR CODE</small>
                </div>
              )}
              <div className="wizard-kv-grid">
                <div className="wizard-kv-item">
                  <span>STAFF NAME</span>
                  <strong>{effectiveSelected?.name}</strong>
                </div>
                <div className="wizard-kv-item">
                  <span>STAFF ID</span>
                  <strong>{effectiveSelected?.employeeId || '—'}</strong>
                </div>
                <div className="wizard-kv-item">
                  <span>DEPARTMENT</span>
                  <strong>{createdPass.department || '—'}</strong>
                </div>
                <div className="wizard-kv-item">
                  <span>REASON</span>
                  <strong>{createdPass.reason || '—'}</strong>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
              {printPass && (
                <button type="button" className="button primary" onClick={() => setPrintPass({ ...printPass })}>
                  <Printer size={16} /> Print Gate Pass
                </button>
              )}
              <Link className="button secondary" to="/staff">
                <BriefcaseBusiness size={16} /> Open Staff Movement
              </Link>
              <button
                type="button"
                className="button secondary"
                style={{ marginLeft: 'auto' }}
                onClick={() => {
                  setCreatedPass(null);
                  setPrintPass(null);
                  setSelected(null);
                  setSearch('');
                }}
              >
                Create Another Staff Pass
              </button>
            </div>
          </div>
        ) : canManageStaff && !effectiveSelected ? (
          <>
            <div className="section-head">
              <div>
                <h2>Find staff member</h2>
                <p>Search by Staff ID, name, department, designation, mobile, or email.</p>
              </div>
              {loading && <AppLoader inline label="Loading staff…" />}
            </div>

            <div className="search-input large-input" style={{ marginBottom: 14 }}>
              <Search size={19} />
              <input
                autoFocus
                placeholder="Search Staff ID, name, department, mobile…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results.length) {
                    e.preventDefault();
                    if (!results[0].hasPassToday) setSelected(results[0]);
                  }
                }}
              />
            </div>

            {results.length ? (
              <div className="student-results">
                {results.map((s) => (
                  <button
                    type="button"
                    key={s._id}
                    disabled={Boolean(s.hasPassToday)}
                    style={s.hasPassToday ? { opacity: 0.65, cursor: 'not-allowed' } : undefined}
                    onClick={() => setSelected(s)}
                  >
                    <Avatar name={s.name} photo={s.photo} />
                    <div>
                      <strong>{s.name}</strong>
                      <small>
                        ID: {s.employeeId || '—'}
                        {s.department || s.designation ? ` · ${s.designation || s.department}` : ''}
                        {s.mobile ? ` · ${s.mobile}` : ''}
                      </small>
                    </div>
                    <span>{s.hasPassToday ? 'Pass today' : 'Select'}</span>
                  </button>
                ))}
              </div>
            ) : (
              <Empty title={loading ? 'Loading staff directory…' : 'No matching staff found'} description="Try searching by Staff ID or full name." />
            )}
          </>
        ) : effectiveSelected ? (
          <>
            <div className="section-head">
              <div>
                <h2>Create Staff Gate Pass</h2>
                <p>OTP verification directly approves the pass and generates its exit QR.</p>
              </div>
              {canManageStaff && (
                <button type="button" className="button secondary small" onClick={() => setSelected(null)}>
                  <ArrowLeft size={14} /> Change staff
                </button>
              )}
            </div>

            <div className="person selected-student" style={{ marginBottom: 16 }}>
              <Avatar name={effectiveSelected.name} photo={effectiveSelected.photo} large />
              <div>
                <strong style={{ fontSize: 15 }}>{effectiveSelected.name}</strong>
                <small>
                  Staff ID: {effectiveSelected.employeeId || '—'}
                  {effectiveSelected.department ? ` · ${effectiveSelected.department}` : ''}
                  {effectiveSelected.designation ? ` · ${effectiveSelected.designation}` : ''}
                </small>
                <small>{effectiveSelected.mobile || effectiveSelected.email || 'No contact on file'}</small>
              </div>
            </div>

            {effectiveSelected.hasPassToday ? (
              <div className="warning-box">
                A gate pass has already been generated for this staff member today. Only one gate pass per day is permitted.
              </div>
            ) : (
              <StaffPassForm
                key={effectiveSelected._id}
                selfId={effectiveSelected._id}
                chooseStaff={false}
                defaults={{
                  staff: effectiveSelected._id,
                  department: effectiveSelected.department || effectiveSelected.designation || '',
                }}
                onSubmit={handleCreateStaffPass}
              />
            )}
          </>
        ) : null}
      </section>

      {/* Right Column: Live Staff Gate Pass Preview */}
      <aside className="gp-preview-panel" aria-label="Staff gate pass preview">
        <div className="gp-preview-head">
          <Printer size={16} />
          <span>Staff Pass Preview</span>
        </div>
        <div className="gp-preview-body">
          <div className="gp-preview-school">
            <img src={crest} alt="Shree Ram Public School logo" />
            <strong>Shree Ram Public School</strong>
            <small>
              KANHRA–BADHRA (CHARKHI-DADRI), HARYANA – 127312
              <br />
              Affiliated to CBSE, New Delhi
            </small>
          </div>
          <span className="gp-preview-badge">STAFF GATE PASS</span>
          {createdPass?.passNumber && (
            <p className="mono" style={{ fontSize: '0.75rem', fontWeight: 700, margin: '0 0 10px' }}>
              Pass ID: {createdPass.passNumber}
            </p>
          )}
          {effectiveSelected ? (
            <>
              <div className="gp-preview-person">
                <Avatar name={effectiveSelected.name} photo={effectiveSelected.photo} large />
                <div>
                  <strong style={{ display: 'block', fontSize: '0.92rem' }}>{effectiveSelected.name}</strong>
                  <small className="muted" style={{ display: 'block' }}>Staff ID: {effectiveSelected.employeeId || '—'}</small>
                  <small className="muted" style={{ display: 'block' }}>{effectiveSelected.designation || effectiveSelected.department || 'Staff'}</small>
                </div>
              </div>
              <dl className="gp-preview-dl">
                <dt>Department</dt>
                <dd>{createdPass?.department || effectiveSelected.department || '—'}</dd>
                <dt>Verification</dt>
                <dd>{createdPass ? 'OTP Verified' : 'Pending OTP'}</dd>
                <dt>Status</dt>
                <dd>{createdPass ? <Badge value="APPROVED" /> : <span className="badge badge-DRAFT">DRAFT</span>}</dd>
              </dl>
            </>
          ) : (
            <p className="muted small" style={{ padding: '18px 8px' }}>
              Search &amp; select a staff member to preview their official gate pass here.
            </p>
          )}
          <div className="gp-preview-qr-box">
            {printPass?.image ? (
              <>
                <img src={printPass.image} alt="Staff Gate Pass QR" />
                <strong style={{ fontSize: '0.74rem', color: '#15803d', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <CheckCircle2 size={14} /> Valid for Exit · Thank you!
                </strong>
              </>
            ) : (
              <>
                <QrCode size={48} style={{ color: 'var(--srps-muted)', opacity: 0.45 }} />
                <small className="muted">Secure QR appears immediately after OTP</small>
              </>
            )}
          </div>
        </div>
      </aside>

      {printPass && (
        <VisitorPassPrint
          kind="staff"
          pass={printPass}
          image={printPass?.image || printPass?.qrImage}
          schoolName={settings.data?.schoolName}
          onClose={() => setPrintPass(null)}
        />
      )}
    </div>
  );
}
