import { recurringExitIssue } from '../../../shared/recurring.mjs';
import { can, assignedGateFor } from '../../../shared/access.mjs';
import { useAuth } from '../context/AuthContext';
import AppLoader from '../components/AppLoader';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import {
  ScanLine, ShieldCheck, Search, DoorOpen, LogIn, X, Camera,
  CheckCircle2, AlertTriangle, XCircle, MapPin, ArrowRight, History,
  FileSearch, SwitchCamera, Clock
} from 'lucide-react';
import { get, post, message } from '../services/api';
import { useData } from '../hooks/useData';
import { Avatar, Badge, Field, Modal, act, time, pretty } from '../components/UI';
import crest from '../assets/logo.jpeg';
import campusPhoto from '../assets/School_Structure.jpg';
import '../styles/gatepass-erp.css';

function classifyFailure(pass, visitor, staffMember, expired, tooEarly, recurringIssue) {
  if (!pass) return null;
  if (expired) {
    return { tone: 'danger', title: 'PASS EXPIRED – EXIT NOT ALLOWED', detail: 'This gate pass validity window has ended.', Icon: XCircle };
  }
  if (pass.status === 'CANCELLED') {
    return { tone: 'danger', title: 'PASS CANCELLED – CONTACT ADMIN', detail: 'This gate pass was cancelled and cannot be used.', Icon: XCircle };
  }
  if (pass.status === 'REJECTED') {
    return { tone: 'danger', title: 'PASS REJECTED – EXIT NOT ALLOWED', detail: 'This request was rejected by administration.', Icon: XCircle };
  }
  if (pass.status === 'PARENT_VERIFICATION_PENDING') {
    return { tone: 'warning', title: 'OTP VERIFICATION REQUIRED', detail: 'Parent OTP verification has not been completed yet.', Icon: AlertTriangle };
  }
  if (pass.status === 'ADMIN_APPROVAL_PENDING' || (staffMember && pass.status === 'REQUESTED')) {
    return { tone: 'warning', title: 'APPROVAL PENDING – EXIT NOT ALLOWED', detail: 'Administrator approval is still pending for this pass.', Icon: AlertTriangle };
  }
  if (pass.status === 'NO_RETURN_REQUIRED' || pass.status === 'RETURNED' || (visitor && pass.status === 'CHECKED_OUT')) {
    return { tone: 'danger', title: 'EXIT ALREADY RECORDED', detail: 'This gate pass has already been used.', Icon: XCircle };
  }
  if (tooEarly) {
    return { tone: 'warning', title: 'EXIT TIME NOT REACHED', detail: 'Scheduled exit time for this pass has not started yet.', Icon: Clock };
  }
  if (recurringIssue) {
    return { tone: 'warning', title: 'PASS CANNOT BE USED TODAY', detail: recurringIssue, Icon: AlertTriangle };
  }
  return { tone: 'danger', title: 'PASS CANNOT BE USED FOR EXIT', detail: `Current status: ${pretty(pass.status)}`, Icon: XCircle };
}

export default function Guard() {
  const { user } = useAuth();
  const { token } = useParams();
  const assignedGate = assignedGateFor(user);
  const [manual, setManual] = useState('');
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitDone, setExitDone] = useState(null);
  const [gate, setGate] = useState(() => assignedGate || 'Main Gate');
  const scannerSectionRef = useRef(null);

  const settings = useData('/settings');
  const summary = useData(can(user, 'gate.verify') ? '/gatepasses/guard/summary' : null);

  async function lookup(value, isToken = false) {
    setError('');
    setExitDone(null);
    setBusy(true);
    setRecord(null);
    try {
      let code = value;
      if (value.includes('://')) {
        const url = new URL(value);
        if (url.origin !== window.location.origin || !url.pathname.startsWith('/gate/verify/')) {
          throw new Error('INVALID GATE PASS — Scan a QR code issued by Shree Ram Public School.');
        }
        code = url.pathname.split('/').pop();
        isToken = true;
      }
      setRecord(await get(`/gatepasses/${isToken ? 'verify' : 'manual'}/${encodeURIComponent(code.trim())}`));
    } catch (e) {
      setError(e.response ? message(e) : e.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (token) lookup(token, true);
  }, [token]);

  useEffect(() => {
    if (assignedGate) setGate(assignedGate);
    else if (settings.data?.gates?.length) setGate(settings.data.gates[0]);
  }, [assignedGate, settings.data]);

  useEffect(() => {
    if (!scanning) return;
    let cancelled = false;
    let started = false;
    const camera = new Html5Qrcode('qr-reader');
    camera
      .start(
        { facingMode },
        { fps: 10, qrbox: { width: 230, height: 230 } },
        (decoded) => {
          if (cancelled) return;
          cancelled = true;
          camera
            .stop()
            .then(() => {
              started = false;
              setScanning(false);
              lookup(decoded, /^[a-f0-9]{64}$/i.test(decoded));
            })
            .catch(() => setScanning(false));
        },
        () => {}
      )
      .then(() => {
        started = true;
        if (cancelled) camera.stop().catch(() => {});
      })
      .catch(() => {
        if (!cancelled) {
          setError('Camera unavailable. Allow camera permission on HTTPS, or verify using the Pass Number below.');
          setScanning(false);
        }
      });
    return () => {
      cancelled = true;
      if (started) camera.stop().catch(() => {});
    };
  }, [scanning, facingMode]);

  const p = record?.pass;
  const visitor = record?.entityType === 'VisitorPass';
  const staffMember = record?.entityType === 'StaffPass';
  const expired = p && (
    visitor
      ? new Date(p.expectedExit) < new Date() && p.status === 'REQUESTED'
      : staffMember
        ? p.expectedReturn && new Date(p.expectedReturn) < new Date() && p.status === 'APPROVED'
        : new Date(p.expiresAt) < new Date() && p.status === 'READY_FOR_EXIT'
  );
  const linkedStudent = p?.student;
  const tooEarly = p && !visitor && !staffMember && p.status === 'READY_FOR_EXIT' && new Date(p.timing.requestedExit) > new Date();
  const recurringIssue = p && !visitor && !staffMember ? recurringExitIssue(p) : null;
  const action = visitor
    ? (p?.status === 'REQUESTED' && !expired ? 'check-in' : p?.status === 'CHECKED_IN' ? 'check-out' : null)
    : staffMember
      ? (p?.status === 'APPROVED' && !expired ? 'exit' : p?.status === 'EXITED' ? 'return' : null)
      : (p?.status === 'READY_FOR_EXIT' && !expired && !tooEarly && !recurringIssue ? 'exit' : p?.status === 'EXITED' ? 'return' : null);

  const canAct = Boolean(action && (staffMember ? can(user, 'staff.move') || can(user, 'gate.move') : can(user, visitor ? 'visitors.move' : 'gate.move')));
  const failure = p && !action ? classifyFailure(p, visitor, staffMember, expired, tooEarly, recurringIssue) : null;

  async function mark() {
    setConfirmOpen(false);
    setBusy(true);
    try {
      const endpoint = staffMember
        ? `/staff-passes/${p._id}/${action}`
        : `/${visitor ? 'visitors' : 'gatepasses'}/${p._id}/${action}`;
      const updated = await act(
        () => post(endpoint, { gate }),
        staffMember ? 'Staff movement recorded' : visitor ? 'Visitor movement recorded' : 'Student movement recorded'
      );
      setRecord({ ...record, pass: { ...p, ...updated, staff: p.staff, student: p.student } });
      setExitDone({
        action,
        at: updated?.timing?.actualExit || updated?.timing?.actualReturn || updated?.exitTime || updated?.returnTime || new Date().toISOString(),
        guardName: user?.name || 'Gate Guard',
        gate,
      });
      summary.reload();
    } catch {
      // toast shown by act()
    } finally {
      setBusy(false);
    }
  }

  async function retryDriverNotice() {
    setBusy(true);
    try {
      const updated = await act(() => post(`/gatepasses/${p._id}/retry-driver-notice`, { gate }), 'Bus driver notification retried');
      setRecord({ ...record, pass: { ...p, ...updated, student: p.student } });
    } catch {} finally {
      setBusy(false);
    }
  }

  async function retryParentNotice() {
    setBusy(true);
    try {
      const updated = await act(() => post(`/gatepasses/${p._id}/retry-parent-notice`, { gate }), 'Parent WhatsApp notification retried');
      setRecord({ ...record, pass: { ...p, ...updated, student: p.student } });
    } catch {} finally {
      setBusy(false);
    }
  }

  const parentWaStatus = p?.parentWhatsAppStatus;
  const parentWaText = {
    SENT: 'Parent has been notified on WhatsApp about the student’s exit.',
    FAILED: 'Exit recorded, but the parent WhatsApp alert failed.',
    UNCONFIGURED: 'Exit recorded, but parent exit WhatsApp template or student mobile is missing.',
  }[parentWaStatus];
  const needsParentRetry = ['FAILED', 'UNCONFIGURED'].includes(parentWaStatus);
  const noticeStatus = p?.busDriverNoticeStatus;
  const noticeText = {
    PENDING: 'Email will be sent after the student exits.',
    SENDING: 'Sending email to the bus driver…',
    SENT: 'Bus driver has been notified by email.',
    FAILED: 'Exit recorded, but the driver email failed.',
    UNCONFIGURED: 'Exit recorded, but driver email or SMTP settings are missing.',
  }[noticeStatus];
  const waStatus = p?.busDriverWhatsAppStatus;
  const waText = {
    PENDING: 'WhatsApp alert will be sent after exit (if enabled).',
    SENDING: 'Sending WhatsApp alert to bus driver…',
    SENT: 'Bus driver has been notified on WhatsApp.',
    FAILED: 'Exit recorded, but driver WhatsApp alert failed.',
    UNCONFIGURED: 'Exit recorded, but APITxT WhatsApp template or driver number is missing.',
    DISABLED: 'WhatsApp alert is disabled for this driver or in School Settings.',
  }[waStatus];
  const needsDriverRetry = ['FAILED', 'UNCONFIGURED'].includes(noticeStatus) || ['FAILED', 'UNCONFIGURED'].includes(waStatus);

  const gatesList = settings.data?.gates?.length ? settings.data.gates : [assignedGate || 'Main Gate'];
  const sd = summary.data;

  function triggerScan() {
    setError('');
    setExitDone(null);
    setScanning(true);
    scannerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  return (
    <>
      {/* --- Reference Mobile Guard Home Dashboard (visible on < 768px) --- */}
      <section className="guard-mobile-home" aria-label="Guard mobile dashboard">
        <div className="guard-mobile-hero">
          <div className="guard-mobile-hero-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <img src={crest} alt="Shree Ram Public School" style={{ width: 40, height: 40, borderRadius: 10, background: '#fff', padding: 2 }} />
              <div>
                <strong style={{ display: 'block', fontSize: '0.95rem', lineHeight: 1.15 }}>Shree Ram Public School</strong>
                <small style={{ opacity: 0.85, fontSize: '0.7rem' }}>Learn · Grow · Excel</small>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong style={{ display: 'block', fontSize: '0.78rem' }}>{user?.name}</strong>
              <small style={{ opacity: 0.82, fontSize: '0.68rem' }}>Guard Portal</small>
            </div>
          </div>
          <div className="guard-mobile-hero-campus">
            <img src={campusPhoto} alt="Shree Ram Public School Main Gate" />
            <span className="guard-mobile-gate-chip">
              <MapPin size={13} /> {gate}
            </span>
          </div>
        </div>

        <button type="button" className="guard-mobile-shortcut" onClick={triggerScan}>
          <span className="guard-mobile-shortcut-icon blue">
            <ScanLine size={26} />
          </span>
          <div style={{ flex: 1 }}>
            <strong>Guard QR Scan</strong>
            <span>Scan Gate Pass QR Code to Verify &amp; Allow Exit</span>
          </div>
          <ArrowRight size={18} className="muted" />
        </button>

        <Link to={can(user, 'passes.view') ? '/gatepasses' : '/logs'} className="guard-mobile-shortcut">
          <span className="guard-mobile-shortcut-icon green">
            <FileSearch size={24} />
          </span>
          <div style={{ flex: 1 }}>
            <strong>View Gate Pass</strong>
            <span>Check Recent Gate Pass Records</span>
          </div>
          <ArrowRight size={18} className="muted" />
        </Link>

        <div className="guard-mobile-summary-card">
          <strong style={{ fontSize: '0.88rem', color: 'var(--srps-ink)' }}>Today’s Summary</strong>
          <div className="guard-mobile-summary-grid">
            <div className="guard-mobile-stat">
              <strong>{sd?.totalToday ?? '—'}</strong>
              <span>Total Pass</span>
            </div>
            <div className="guard-mobile-stat">
              <strong>{sd?.studentToday ?? '—'}</strong>
              <span>Students</span>
            </div>
            <div className="guard-mobile-stat">
              <strong>{sd?.staffToday ?? '—'}</strong>
              <span>Staff</span>
            </div>
          </div>
        </div>
      </section>

      {/* --- Reference Desktop Header Banner (Screenshots 3 & 4) --- */}
      <section className="guard-portal-banner" aria-label="Guard QR Scan header">
        <img className="guard-portal-banner-bg" src={campusPhoto} alt="" aria-hidden="true" />
        <div className="guard-portal-banner-left">
          <div className="guard-shield-badge">
            <ShieldCheck size={28} />
          </div>
          <div>
            <h1>Guard QR Scan</h1>
            <p>Scan the Gate Pass QR Code to Verify Student / Staff Exit · {user?.name}</p>
          </div>
        </div>
        <div className="guard-portal-banner-right">
          <div className="guard-gate-pill">
            <span className="guard-live-dot" aria-hidden="true" />
            <select
              aria-label="Your gate"
              className="guard-gate-select"
              value={gate}
              disabled={Boolean(assignedGate)}
              onChange={(e) => setGate(e.target.value)}
            >
              {gatesList.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* --- 3-Step Guard Workflow Strip --- */}
      <div className="guard-steps-strip" aria-label="Guard verification steps">
        <div className={`guard-step-item ${p || scanning ? 'done' : ''}`}>
          <span className="guard-step-num">1</span>
          <div>
            <strong>Scan QR Code</strong>
            <span>Tap the button &amp; scan gate pass QR</span>
          </div>
        </div>
        <ArrowRight size={17} style={{ color: '#1d6fe2' }} aria-hidden="true" />
        <div className={`guard-step-item ${p && action ? 'done' : ''}`}>
          <span className="guard-step-num">2</span>
          <div>
            <strong>Verify Gate Pass</strong>
            <span>System validates pass authenticity</span>
          </div>
        </div>
        <ArrowRight size={17} style={{ color: '#1d6fe2' }} aria-hidden="true" />
        <div className={`guard-step-item ${exitDone ? 'done' : ''}`}>
          <span className="guard-step-num">3</span>
          <div>
            <strong>Allow Exit</strong>
            <span>Confirm physical exit &amp; record timestamp</span>
          </div>
        </div>
      </div>

      {/* --- 3-Column Desktop Portal Grid --- */}
      <div className="guard-desktop-grid" ref={scannerSectionRef}>
        {/* Column 1: Scan QR Code */}
        <section className="guard-panel-card">
          <div className="guard-panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Camera size={17} /> Scan QR Code
            </span>
          </div>
          <div className="guard-panel-body">
            {scanning ? (
              <>
                <div id="qr-reader" style={{ borderRadius: 12, overflow: 'hidden', marginBottom: 12 }} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="button secondary"
                    style={{ flex: 1 }}
                    onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  >
                    <SwitchCamera size={16} /> Switch
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    style={{ flex: 1 }}
                    onClick={() => setScanning(false)}
                  >
                    <X size={16} /> Stop camera
                  </button>
                </div>
              </>
            ) : (
              <div className="guard-tap-stage">
                <div className="guard-tap-ring">
                  <span className="guard-tap-pulse" aria-hidden="true" />
                  <button type="button" className="guard-tap-btn" onClick={triggerScan}>
                    <ScanLine size={42} strokeWidth={2.2} />
                    <strong>Tap to Scan</strong>
                    <span>Open Camera &amp; Scan Gate Pass QR</span>
                  </button>
                </div>
              </div>
            )}

            <div className="or" style={{ margin: '14px 0 12px' }}>OR VERIFY MANUALLY</div>
            <form onSubmit={(e) => { e.preventDefault(); lookup(manual); }}>
              <Field label="Gate pass number">
                <input
                  autoCapitalize="characters"
                  required
                  placeholder="SRPS-GP-2026-000001"
                  value={manual}
                  onChange={(e) => setManual(e.target.value.toUpperCase())}
                />
              </Field>
              <button className="button secondary full" disabled={busy}>
                {busy && <AppLoader inline label="Processing…" />}
                <Search size={17} /> Verify pass
              </button>
            </form>

            <div className="note" style={{ marginTop: 14, fontSize: '0.76rem' }}>
              <strong>Note:</strong> Please scan the QR code printed on the official Gate Pass from a student or staff member.
            </div>
          </div>
        </section>

        {/* Column 2: Verification Result */}
        <section className="guard-panel-card">
          <div className={`guard-panel-header ${exitDone || (p && action) ? 'success' : failure ? failure.tone : error ? 'danger' : ''}`}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              {exitDone ? <CheckCircle2 size={18} /> : failure ? <failure.Icon size={18} /> : <ShieldCheck size={18} />}
              {exitDone ? 'Exit Recorded Successfully' : p && action ? 'Verification Successful!' : failure ? 'Exit Not Allowed' : error ? 'Invalid Gate Pass' : 'Verification Status'}
            </span>
          </div>
          <div className="guard-panel-body">
            {error && (
              <div className="guard-result-status danger" role="alert">
                <XCircle size={40} />
                <strong>INVALID GATE PASS</strong>
                <span>{error}</span>
              </div>
            )}

            {busy && !p && <AppLoader label="Verifying pass with server…" />}

            {!busy && !p && !error && (
              <div className="empty" style={{ padding: '40px 16px' }}>
                <ShieldCheck size={56} style={{ color: '#0e7c7b', opacity: 0.55 }} />
                <h2>A safer gate starts here</h2>
                <p>Scan a Gate Pass QR code or enter a pass number to verify identity and authorize exit.</p>
              </div>
            )}

            {p && (
              <>
                {exitDone ? (
                  <div className="guard-result-status valid">
                    <CheckCircle2 size={44} />
                    <strong>EXIT RECORDED SUCCESSFULLY</strong>
                    <span>Recorded at {time(exitDone.at)} · Verified by {exitDone.guardName} ({exitDone.gate})</span>
                  </div>
                ) : action ? (
                  <div className="guard-result-status valid">
                    <CheckCircle2 size={42} />
                    <strong>
                      {action === 'return'
                        ? (staffMember ? 'AWAITING STAFF RETURN' : 'AWAITING STUDENT RETURN')
                        : action === 'check-out'
                          ? 'VISITOR ON CAMPUS'
                          : 'GATE PASS VALID'}
                    </strong>
                    <span>{p.gatePassNumber || p.passNumber} · Verified by {user?.name} ({gate})</span>
                  </div>
                ) : failure ? (
                  <div className={`guard-result-status ${failure.tone}`}>
                    <failure.Icon size={42} />
                    <strong>{failure.title}</strong>
                    <span>{failure.detail}</span>
                  </div>
                ) : null}

                {p.recurring?.enabled && (
                  <div className="note" style={{ marginBottom: 12 }}>
                    <strong>Reusable pass: {p.passDate} to {p.recurring.endDate}</strong>
                    <p>Daily exit from {p.recurring.exitTime} IST. {recurringIssue}</p>
                  </div>
                )}

                {p.parentVerification?.method === 'DEVELOPMENT_OTP' && (
                  <div className="warning-box" style={{ marginBottom: 12 }}>
                    Development test pass — parent contact was simulated.
                  </div>
                )}

                <div className="guard-person" style={{ marginBottom: 14 }}>
                  <Avatar
                    large
                    name={visitor ? p.name : staffMember ? p.staff?.name : linkedStudent?.name || 'Student record deleted'}
                    photo={visitor ? p.photo : staffMember ? p.staff?.photo : linkedStudent?.photo}
                  />
                  <h2>{visitor ? p.name : staffMember ? p.staff?.name : linkedStudent?.name || 'Student record deleted'}</h2>
                  <p>
                    {visitor
                      ? 'Visitor'
                      : staffMember
                        ? `Staff ID: ${p.staff?.employeeId || '—'} · ${p.department || 'Staff'}`
                        : linkedStudent
                          ? `Class ${linkedStudent.className}-${linkedStudent.section} · ${linkedStudent.admissionNumber}`
                          : 'Historical pass'}
                  </p>
                  <Badge value={expired ? 'EXPIRED' : p.status} />
                </div>

                <dl>
                  {staffMember ? (
                    <>
                      <dt>Staff ID</dt><dd>{p.staff?.employeeId || '—'}</dd>
                      <dt>Department</dt><dd>{p.department || '—'}</dd>
                      <dt>Reason</dt><dd>{p.reason || '—'}</dd>
                      <dt>Approved by</dt><dd>{p.approvedBy?.name || 'School administration'}</dd>
                      <dt>Expected return</dt><dd>{time(p.expectedReturn)}</dd>
                      {p.exitTime && <><dt>Exit time</dt><dd>{time(p.exitTime)}</dd></>}
                      {p.returnTime && <><dt>Return time</dt><dd>{time(p.returnTime)}</dd></>}
                    </>
                  ) : visitor ? (
                    <>
                      <dt>Person to meet</dt><dd>{p.personToMeet}</dd>
                      <dt>Reason</dt><dd>{p.purpose}</dd>
                      <dt>Expected exit</dt><dd>{time(p.expectedExit)}</dd>
                    </>
                  ) : (
                    <>
                      <dt>Authorized guardian</dt><dd>{p.guardian?.name} ({p.guardian?.type})</dd>
                      <dt>Reason</dt><dd>{p.reason}</dd>
                      <dt>Expected return</dt><dd>{time(p.timing?.expectedReturn)}</dd>
                      <dt>Approved by</dt><dd>{p.approval?.approvedBy?.name || 'School authority'}</dd>
                      <dt>Allowed exit from</dt><dd>{time(p.timing?.requestedExit)}</dd>
                      <dt>Exit time</dt><dd>{time(p.timing?.actualExit)}</dd>
                      {p.busNumber && <><dt>Bus number</dt><dd>{p.busNumber}</dd></>}
                    </>
                  )}
                </dl>

                {!visitor && !staffMember && parentWaText && (
                  <div className={needsParentRetry ? 'warning-box' : 'note'} style={{ marginTop: 12 }}>
                    <strong>Parent WhatsApp: {parentWaStatus}</strong>
                    <p>{parentWaText}</p>
                    {needsParentRetry && can(user, 'gate.move') && (
                      <button disabled={busy} className="button secondary small" onClick={retryParentNotice}>
                        {busy && <AppLoader inline label="Retrying…" />}Retry parent WhatsApp
                      </button>
                    )}
                  </div>
                )}

                {!visitor && !staffMember && p.busNumber && (noticeText || waText) && (
                  <div className={needsDriverRetry ? 'warning-box' : 'note'} style={{ marginTop: 12 }}>
                    {noticeText && <><strong>Bus driver email: {noticeStatus}</strong><p>{noticeText}</p></>}
                    {waText && waStatus !== 'DISABLED' && (
                      <>
                        <strong style={{ display: 'block', marginTop: noticeText ? 6 : 0 }}>Bus driver WhatsApp: {waStatus}</strong>
                        <p>{waText}</p>
                      </>
                    )}
                    {needsDriverRetry && can(user, 'gate.move') && (
                      <button disabled={busy} className="button secondary small" onClick={retryDriverNotice}>
                        {busy && <AppLoader inline label="Retrying…" />}Retry driver notice
                      </button>
                    )}
                  </div>
                )}

                {canAct && (
                  <button
                    type="button"
                    disabled={busy}
                    className="guard-allow-exit-btn"
                    onClick={() => setConfirmOpen(true)}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      {busy ? <AppLoader inline label="Processing…" /> : ['exit', 'check-out'].includes(action) ? <DoorOpen size={22} /> : <LogIn size={22} />}
                      {prettyAction(action, staffMember, visitor)}
                    </span>
                    <small>Tap to confirm physical movement at {gate}</small>
                  </button>
                )}
              </>
            )}
          </div>
        </section>

        {/* Column 3: Live Exit History */}
        <section className="guard-panel-card">
          <div className="guard-panel-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <History size={17} /> Exit History
            </span>
            {can(user, 'logs.view') && (
              <Link to="/logs" style={{ color: '#fff', fontSize: '0.74rem', fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                View All <ArrowRight size={13} />
              </Link>
            )}
          </div>
          <div className="guard-panel-body">
            {sd?.recentScans?.length ? (
              <div className="guard-history-list">
                {sd.recentScans.map((item) => (
                  <div className="guard-history-item" key={`${item.type}-${item._id}`}>
                    <Avatar name={item.name} photo={item.photo} />
                    <div className="guard-history-meta">
                      <strong>{item.name}</strong>
                      <small>{item.subline || item.identifier}</small>
                      <small>{item.guardName} · {item.exitTime ? new Date(item.exitTime).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : ''}</small>
                    </div>
                    <span className="guard-allowed-pill">
                      <CheckCircle2 size={11} /> Allowed
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty" style={{ padding: '24px 10px' }}>
                <History size={32} style={{ opacity: 0.4 }} />
                <p className="small muted">Recent verified exits will appear here live.</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* --- Explicit Physical Exit Confirmation Modal --- */}
      {confirmOpen && p && (
        <Modal
          title="Confirm Physical Movement"
          onClose={() => !busy && setConfirmOpen(false)}
        >
          <p style={{ fontSize: '0.95rem', lineHeight: 1.5, marginBottom: 16 }}>
            Confirm that <strong>{visitor ? p.name : staffMember ? p.staff?.name : linkedStudent?.name}</strong> is physically {['exit', 'check-out'].includes(action) ? 'exiting' : 'entering/returning to'} the school through <strong>{gate}</strong>?
          </p>
          <div className="note" style={{ marginBottom: 16, fontSize: '0.8rem' }}>
            Server timestamp and your Guard ID ({user?.name}) will be permanently logged.
          </div>
          <div className="form-footer">
            <button type="button" className="button secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>
              Cancel
            </button>
            <button type="button" className="button primary" disabled={busy} onClick={mark}>
              {busy && <AppLoader inline label="Recording…" />}
              <CheckCircle2 size={17} /> Confirm Exit
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

function prettyAction(action, staffMember, visitor) {
  if (staffMember) return action === 'exit' ? 'ALLOW STAFF EXIT' : 'MARK STAFF RETURN';
  if (visitor) return action === 'check-in' ? 'CHECK VISITOR IN' : 'CHECK VISITOR OUT';
  return action === 'exit' ? 'ALLOW EXIT' : 'MARK STUDENT RETURN';
}
