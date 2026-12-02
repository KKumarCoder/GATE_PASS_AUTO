import { Link } from 'react-router-dom';
import { ArrowUpRight, Trash2, RefreshCw, Printer, Eye, RotateCcw } from 'lucide-react';
import { Empty, Table, Avatar, Badge, IconButton, time } from './UI';

function renderStaffBadge() {
  return (
    <span
      className="badge"
      style={{
        background: 'var(--srps-teal-soft)',
        color: 'var(--srps-teal-ink)',
        fontSize: '10px',
        padding: '2px 7px',
      }}
    >
      STAFF
    </span>
  );
}

function renderStudentBadge() {
  return (
    <span
      className="badge"
      style={{
        background: 'var(--srps-blue-soft)',
        color: 'var(--srps-blue-ink)',
        fontSize: '10px',
        padding: '2px 7px',
      }}
    >
      STUDENT
    </span>
  );
}

export function PassTable({
  items = [],
  admin = false,
  onStatus,
  onDelete,
  deleted = false,
  onRestore,
  onPrintStaff,
  onViewStaff,
}) {
  if (!items.length) {
    return <Empty title="No gate passes to show" />;
  }

  return (
    <>
      <div className="desktop-table-only">
        <Table headers={['PERSON / TYPE', 'PASS NUMBER', 'REASON', 'STATUS', 'EXIT / REQUESTED', 'ACTIONS']}>
          {items.map((p) => {
            const isStaff = p.passType === 'STAFF' || Boolean(p.staff && !p.student);
            if (isStaff) {
              const staffPerson = p.staff || {};
              const num = p.gatePassNumber || p.passNumber;
              return (
                <tr key={p._id}>
                  <td>
                    <div className="person">
                      <Avatar name={staffPerson.name || 'Staff member'} photo={staffPerson.photo} />
                      <div>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <strong>{staffPerson.name || 'Staff member'}</strong>
                          {renderStaffBadge()}
                        </div>
                        <small>
                          {staffPerson.employeeId ? `ID: ${staffPerson.employeeId}` : 'Staff'} ·{' '}
                          {p.department || staffPerson.designation || staffPerson.staffRole || 'School Staff'}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td className="mono">{num}</td>
                  <td>{p.reason || 'Staff movement'}</td>
                  <td><Badge value={p.status} /></td>
                  <td>
                    {time(p.timing?.actualExit || p.exitTime || p.timing?.requestedExit || p.createdAt)}
                    {p.expectedReturn && <small>Return: {time(p.expectedReturn)}</small>}
                  </td>
                  <td>
                    <div className="actions">
                      {onViewStaff && (
                        <IconButton
                          icon={Eye}
                          label={`View ${num}`}
                          tooltip="View staff pass"
                          tone="blue"
                          onClick={() => onViewStaff(p)}
                        />
                      )}
                      {onPrintStaff && (
                        <IconButton
                          icon={Printer}
                          label={`Print ${num}`}
                          tooltip="Print pass"
                          tone="purple"
                          onClick={() => onPrintStaff(p)}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            }

            const effectiveStatus =
              p.expiresAt && new Date(p.expiresAt) < new Date() && p.status === 'READY_FOR_EXIT'
                ? 'EXPIRED'
                : p.status;

            return (
              <tr key={p._id}>
                <td>
                  <div className="person">
                    <Avatar name={p.student?.name || 'Student record deleted'} photo={p.student?.photo} />
                    <div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <strong>{p.student?.name || 'Student record deleted'}</strong>
                        {renderStudentBadge()}
                      </div>
                      <small>{p.student ? `Class ${p.student.className}-${p.student.section}` : 'Historical pass'}</small>
                    </div>
                  </div>
                </td>
                <td className="mono">{p.gatePassNumber}</td>
                <td>{p.requestType?.replaceAll('_', ' ') || p.reason}</td>
                <td><Badge value={effectiveStatus} /></td>
                <td>
                  {time(p.timing?.actualExit || p.timing?.requestedExit)}
                  {p.timing?.actualExit && p.timing?.exitGate && <small>Gate: {p.timing.exitGate}</small>}
                </td>
                <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                  <div className="actions" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                    {deleted ? (
                      <IconButton
                        icon={RotateCcw}
                        label={`Restore ${p.gatePassNumber}`}
                        tooltip="Restore pass"
                        tone="green"
                        onClick={() => onRestore(p)}
                      />
                    ) : (
                      <>
                        <Link
                          to={`/gatepasses/${p._id}`}
                          className="icon-button has-tooltip tone-blue"
                          aria-label={`Open ${p.gatePassNumber}`}
                          title="View pass"
                          data-tooltip="View pass"
                        >
                          <ArrowUpRight size={17} />
                        </Link>
                        {p.qr?.generatedAt && (
                          <Link
                            to={`/gatepasses/${p._id}/print`}
                            className="icon-button has-tooltip tone-purple"
                            aria-label={`Print ${p.gatePassNumber}`}
                            title="Print pass"
                            data-tooltip="Print pass"
                          >
                            <Printer size={16} />
                          </Link>
                        )}
                        {admin && ['DRAFT', 'PARENT_VERIFICATION_PENDING', 'ADMIN_APPROVAL_PENDING', 'READY_FOR_EXIT'].includes(p.status) && (
                          <IconButton
                            icon={RefreshCw}
                            size={16}
                            label={`Update status for ${p.gatePassNumber}`}
                            tooltip="Update status"
                            tone="orange"
                            onClick={() => onStatus(p)}
                          />
                        )}
                        {admin && (
                          <IconButton
                            icon={Trash2}
                            size={16}
                            label={`Delete ${p.gatePassNumber}`}
                            tooltip="Delete pass"
                            tone="red"
                            onClick={() => onDelete(p)}
                          />
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      </div>

      <div className="mobile-card-list">
        {items.map((p) => {
          const isStaff = p.passType === 'STAFF' || Boolean(p.staff && !p.student);
          if (isStaff) {
            const staffPerson = p.staff || {};
            const num = p.gatePassNumber || p.passNumber;
            return (
              <article className="mobile-data-card" key={p._id}>
                <div className="mobile-data-card-top">
                  <div className="person">
                    <Avatar name={staffPerson.name || 'Staff member'} photo={staffPerson.photo} />
                    <div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <strong>{staffPerson.name || 'Staff member'}</strong>
                        {renderStaffBadge()}
                      </div>
                      <small>{p.department || staffPerson.designation || staffPerson.staffRole || 'Staff'}</small>
                    </div>
                  </div>
                  <Badge value={p.status} />
                </div>
                <div className="mobile-data-card-meta">
                  <div>
                    <span>Pass number</span>
                    <strong className="mono">{num}</strong>
                  </div>
                  <div>
                    <span>Exit / requested</span>
                    <strong>{time(p.timing?.actualExit || p.exitTime || p.timing?.requestedExit || p.createdAt)}</strong>
                  </div>
                </div>
                <div className="mobile-data-card-actions">
                  {onViewStaff && (
                    <IconButton icon={Eye} label={`View ${num}`} tooltip="View details" tone="blue" onClick={() => onViewStaff(p)} />
                  )}
                  {onPrintStaff && (
                    <IconButton icon={Printer} label={`Print ${num}`} tooltip="Print pass" tone="purple" onClick={() => onPrintStaff(p)} />
                  )}
                </div>
              </article>
            );
          }

          const effectiveStatus =
            p.expiresAt && new Date(p.expiresAt) < new Date() && p.status === 'READY_FOR_EXIT'
              ? 'EXPIRED'
              : p.status;

          return (
            <article className="mobile-data-card" key={p._id}>
              <div className="mobile-data-card-top">
                <div className="person">
                  <Avatar name={p.student?.name || 'Student record deleted'} photo={p.student?.photo} />
                  <div>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong>{p.student?.name || 'Student record deleted'}</strong>
                      {renderStudentBadge()}
                    </div>
                    <small>{p.student ? `Class ${p.student.className}-${p.student.section}` : 'Historical pass'}</small>
                  </div>
                </div>
                <Badge value={effectiveStatus} />
              </div>
              <div className="mobile-data-card-meta">
                <div>
                  <span>Pass number</span>
                  <strong className="mono">{p.gatePassNumber}</strong>
                </div>
                <div>
                  <span>Exit / requested</span>
                  <strong>{time(p.timing?.actualExit || p.timing?.requestedExit)}</strong>
                </div>
                <div>
                  <span>Reason</span>
                  <strong>{p.requestType?.replaceAll('_', ' ') || p.reason}</strong>
                </div>
                {p.timing?.actualExit && p.timing?.exitGate && (
                  <div>
                    <span>Gate</span>
                    <strong>{p.timing.exitGate}</strong>
                  </div>
                )}
              </div>
              <div className="mobile-data-card-actions">
                {deleted ? (
                  <button type="button" className="button secondary small" onClick={() => onRestore(p)}>
                    <RotateCcw size={14} /> Restore
                  </button>
                ) : (
                  <>
                    <Link
                      to={`/gatepasses/${p._id}`}
                      className="icon-button tone-blue"
                      aria-label={`Open ${p.gatePassNumber}`}
                      title="View pass"
                    >
                      <ArrowUpRight size={17} />
                    </Link>
                    {p.qr?.generatedAt && (
                      <Link
                        to={`/gatepasses/${p._id}/print`}
                        className="icon-button tone-purple"
                        aria-label={`Print ${p.gatePassNumber}`}
                        title="Print pass"
                      >
                        <Printer size={16} />
                      </Link>
                    )}
                    {admin && ['DRAFT', 'PARENT_VERIFICATION_PENDING', 'ADMIN_APPROVAL_PENDING', 'READY_FOR_EXIT'].includes(p.status) && (
                      <IconButton icon={RefreshCw} size={16} label={`Update status for ${p.gatePassNumber}`} tooltip="Update status" tone="orange" onClick={() => onStatus(p)} />
                    )}
                    {admin && (
                      <IconButton icon={Trash2} size={16} label={`Delete ${p.gatePassNumber}`} tooltip="Delete pass" tone="red" onClick={() => onDelete(p)} />
                    )}
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
