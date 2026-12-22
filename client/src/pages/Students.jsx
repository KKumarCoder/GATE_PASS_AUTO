import { can } from '../../../shared/access.mjs';
import AppLoader from '../components/AppLoader';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Plus, Search, Upload, Eye, Pencil, Trash2, UserX, UserCheck, TicketPlus, Images } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useData, useDebounce } from '../hooks/useData';
import { api, post, message } from '../services/api';
import BulkPhotoUploadModal from '../components/BulkPhotoUploadModal';
import { PageTitle, Table, Avatar, Badge, IconButton, Empty, DataState, Modal, Field, Pager, act, PhotoUpload } from '../components/UI';

const classOptions = [...Array.from({ length: 3 }, (_, i) => [`BALVATIKA ${i + 1}`, `Balvatika ${i + 1}`]), ...Array.from({ length: 12 }, (_, i) => [String(i + 1), `Class ${i + 1}`])];
const sectionOptions = ['MARS', 'VENUS', 'JUPITER'];
const fields = [
  ['admissionNumber', 'Admission number', true],
  ['name', 'Student name', true],
  ['className', 'Class', true],
  ['section', 'Section', true],
  ['villageName', 'Village name', true],
  ['rollNumber', 'Roll number'],
  ['fatherName', 'Father name'],
  ['motherName', 'Mother name'],
  ['guardianName', 'Guardian name'],
  ['primaryMobile', 'Registered parent mobile', true],
  ['email', 'Student email', true],
  ['alternativeMobile', 'Alternative mobile'],
  ['address', 'Address'],
  ['transportType', 'Transport type'],
  ['busRoute', 'Bus route'],
];

function StudentForm({ student, onClose, onSave }) {
  const { register, handleSubmit, setValue, watch, formState: { isSubmitting } } = useForm({
    defaultValues: student
      ? Object.fromEntries([...fields.map((f) => f[0]), 'photo', 'gender', 'status', 'dateOfBirth'].map((k) => [k, k === 'dateOfBirth' ? (student[k] ? student[k].slice(0, 10) : '') : student[k] || '']))
      : { status: 'ACTIVE', photo: '', gender: '' },
  });

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        if (values.dateOfBirth) values.dateOfBirth = new Date(values.dateOfBirth).toISOString();
        try {
          await act(() => (student ? api.put(`/students/${student._id}`, values) : post('/students', values)));
          onSave();
          onClose();
        } catch {}
      })}
    >
      <PhotoUpload value={watch('photo')} onChange={(v) => setValue('photo', v)} />
      <div className="form-grid">
        {fields.map(([name, label, required]) => (
          <Field key={name} label={`${label}${required ? ' *' : ''}`}>
            <input
              type={name === 'email' ? 'email' : 'text'}
              required={required}
              {...register(name, { required })}
              placeholder={name.includes('Mobile') ? '+91XXXXXXXXXX' : name === 'email' ? 'student@example.com' : ''}
            />
          </Field>
        ))}
        <Field label="Date of birth"><input type="date" {...register('dateOfBirth')} /></Field>
        <Field label="Gender">
          <select {...register('gender')}>
            <option value="">Select</option>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
          </select>
        </Field>
        <Field label="Status">
          <select {...register('status')}>
            <option>ACTIVE</option>
            <option>INACTIVE</option>
            <option>ALUMNI</option>
          </select>
        </Field>
      </div>
      <div className="form-footer">
        <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={isSubmitting}>
          {isSubmitting && <AppLoader inline label="Processing…" />}Save student
        </button>
      </div>
    </form>
  );
}

export default function Students() {
  const { user } = useAuth();
  const admin = can(user, 'students.manage');
  const [search, setSearch] = useState('');
  const [className, setClass] = useState('');
  const [section, setSection] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [statusBusy, setStatusBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState(null);
  const [view, setView] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [bulkPhotosOpen, setBulkPhotosOpen] = useState(false);
  const q = useDebounce(search);
  const query = useData(
    `/students?q=${encodeURIComponent(q.trim())}&className=${encodeURIComponent(className)}&section=${encodeURIComponent(section)}&status=${status}&page=${page}`,
    { keepPrevious: Boolean(search) },
  );

  function toggleStudent(student) {
    setSelected((prev) => (prev.some((s) => s._id === student._id) ? prev.filter((s) => s._id !== student._id) : [...prev, student]));
  }

  async function removeSelected() {
    setDeleting(true);
    const failed = [];
    let deleted = 0;
    for (const student of selected) {
      try {
        await api.delete(`/students/${student._id}`);
        deleted++;
      } catch (error) {
        failed.push({ ...student, error: message(error) });
      }
    }
    setSelected(failed);
    setBulkResult({ deleted, failed });
    setDeleting(false);
    query.reload();
  }

  async function toggleStatus(student) {
    setStatusBusy(true);
    try {
      await act(
        () => api.patch(`/students/${student._id}/status`, { status: student.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
        student.status === 'ACTIVE' ? 'Student moved to Disabled students' : 'Student activated',
      );
      setSelected((prev) => prev.filter((s) => s._id !== student._id));
      query.reload();
    } catch {} finally {
      setStatusBusy(false);
    }
  }

  async function removeStudent() {
    setDeleting(true);
    try {
      await act(() => api.delete(`/students/${deleteTarget._id}`), 'Student deleted permanently');
      setSelected((prev) => prev.filter((s) => s._id !== deleteTarget._id));
      setDeleteTarget(null);
      setView(null);
      query.reload();
    } catch {} finally {
      setDeleting(false);
    }
  }

  const rows = query.data?.items || [];

  return (
    <>
      <PageTitle title="Student directory" description="A trusted record for every student and their family.">
        {admin && (
          <>
            <label className="button secondary">
              <Upload size={16} />
              {importing ? <><AppLoader inline label="Importing students" /> Importing…</> : 'Import CSV / Excel'}
              <input
                hidden
                type="file"
                accept=".csv,.xlsx"
                disabled={importing}
                onChange={async (e) => {
                  if (!e.target.files[0]) return;
                  const data = new FormData();
                  data.append('file', e.target.files[0]);
                  setImporting(true);
                  try {
                    await act(() => post('/students/import', data), 'Students imported');
                    query.reload();
                  } catch {} finally {
                    setImporting(false);
                    e.target.value = '';
                  }
                }}
              />
            </label>
            <button type="button" className="button secondary" onClick={() => setBulkPhotosOpen(true)}>
              <Images size={16} /> Bulk Upload Photos
            </button>
            <button className="button primary" onClick={() => setEdit({})}>
              <Plus size={16} /> Add student
            </button>
          </>
        )}
      </PageTitle>

      <section className="card table-card">
        <div className="filter-bar" role="group" aria-label="Student lists">
          {[['ACTIVE', 'Active students'], ['INACTIVE', 'Disabled students'], ['ALUMNI', 'Alumni'], ['', 'All students']].map(([value, label]) => (
            <button
              key={value}
              className={`button ${status === value ? 'primary' : 'secondary'}`}
              aria-pressed={status === value}
              onClick={() => {
                setStatus(value);
                setPage(1);
                setSelected([]);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="filter-bar">
          <div className="search-input">
            <Search size={17} />
            <input
              placeholder="Admission no., name, father name, mobile or email"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            className="compact-input"
            aria-label="Filter by class"
            value={className}
            onChange={(e) => {
              setClass(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All classes</option>
            {classOptions.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select
            className="compact-input"
            aria-label="Filter by section"
            value={section}
            onChange={(e) => {
              setSection(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All sections</option>
            {sectionOptions.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>

        {admin && selected.length > 0 && (
          <div className="filter-bar">
            <strong>{selected.length} students selected (across pages)</strong>
            <button
              className="button danger"
              onClick={() => {
                setBulkResult(null);
                setBulkOpen(true);
              }}
            >
              <Trash2 size={16} /> Delete selected
            </button>
            <button className="button secondary" onClick={() => setSelected([])}>Clear selection</button>
          </div>
        )}

        <DataState query={query}>
          {rows.length ? (
            <>
              <div className="desktop-table-only">
                <Table
                  headers={[
                    ...(admin
                      ? [
                          <input
                            key="select"
                            type="checkbox"
                            aria-label="Select all students on this page"
                            checked={Boolean(rows.length) && rows.every((s) => selected.some((item) => item._id === s._id))}
                            onChange={(e) => {
                              setSelected((prev) =>
                                e.target.checked
                                  ? [...prev, ...rows.filter((s) => !prev.some((item) => item._id === s._id))]
                                  : prev.filter((s) => !rows.some((item) => item._id === s._id)),
                              );
                            }}
                          />,
                        ]
                      : []),
                    'STUDENT',
                    'ADMISSION NO.',
                    'CLASS',
                    'PARENT / GUARDIAN',
                    'REGISTERED MOBILE',
                    'STUDENT EMAIL',
                    'STATUS',
                    'ACTIONS',
                  ]}
                >
                  {rows.map((s) => (
                    <tr key={s._id}>
                      {admin && (
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select ${s.name} (${s.admissionNumber})`}
                            checked={selected.some((item) => item._id === s._id)}
                            onChange={() => toggleStudent(s)}
                          />
                        </td>
                      )}
                      <td>
                        <div className="person">
                          <Avatar name={s.name} photo={s.photo} />
                          <strong>{s.name}</strong>
                        </div>
                      </td>
                      <td className="mono">{s.admissionNumber}</td>
                      <td>{s.className}-{s.section}</td>
                      <td>{s.fatherName || s.guardianName || '—'}</td>
                      <td>{s.primaryMobile}</td>
                      <td>{s.email || '—'}</td>
                      <td><Badge value={s.status} /></td>
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        <div className="actions student-row-actions" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                          <IconButton icon={Eye} label={`View ${s.name}`} tooltip="View profile" tone="blue" onClick={() => setView(s)} />
                          {admin && (
                            <>
                              <IconButton icon={Pencil} size={16} label={`Edit ${s.name}`} tooltip="Edit student" tone="purple" onClick={() => setEdit(s)} />
                              <IconButton
                                icon={s.status === 'ACTIVE' ? UserX : UserCheck}
                                label={s.status === 'ACTIVE' ? `Deactivate ${s.name}` : `Activate ${s.name}`}
                                tooltip={s.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                                tone={s.status === 'ACTIVE' ? 'orange' : 'green'}
                                disabled={statusBusy}
                                onClick={() => toggleStatus(s)}
                              />
                              <IconButton icon={Trash2} size={16} label={`Delete ${s.name}`} tooltip="Delete student" tone="red" onClick={() => setDeleteTarget(s)} />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>

              <div className="mobile-card-list">
                {rows.map((s) => (
                  <article className="mobile-data-card" key={s._id}>
                    <div className="mobile-data-card-top">
                      <div className="person">
                        {admin && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${s.name} (${s.admissionNumber})`}
                            checked={selected.some((item) => item._id === s._id)}
                            onChange={() => toggleStudent(s)}
                            style={{ width: '18px', height: '18px', flexShrink: 0 }}
                          />
                        )}
                        <Avatar name={s.name} photo={s.photo} />
                        <div>
                          <strong>{s.name}</strong>
                          <small>Adm {s.admissionNumber} · {s.className}-{s.section}</small>
                        </div>
                      </div>
                      <Badge value={s.status} />
                    </div>
                    <div className="mobile-data-card-meta">
                      <div>
                        <span>Parent / guardian</span>
                        <strong>{s.fatherName || s.guardianName || '—'}</strong>
                      </div>
                      <div>
                        <span>Registered mobile</span>
                        <strong>{s.primaryMobile}</strong>
                      </div>
                    </div>
                    <div className="mobile-data-card-actions">
                      {can(user, 'passes.create') && s.status === 'ACTIVE' && (
                        <Link
                          className="icon-button tone-teal"
                          to={`/gatepasses/new?student=${s._id}`}
                          aria-label={`New gate pass for ${s.name}`}
                          title="New gate pass"
                        >
                          <TicketPlus size={17} />
                        </Link>
                      )}
                      <IconButton icon={Eye} label={`View ${s.name}`} tooltip="View profile" tone="blue" onClick={() => setView(s)} />
                      {admin && (
                        <>
                          <IconButton icon={Pencil} size={16} label={`Edit ${s.name}`} tooltip="Edit student" tone="purple" onClick={() => setEdit(s)} />
                          <IconButton
                            icon={s.status === 'ACTIVE' ? UserX : UserCheck}
                            label={s.status === 'ACTIVE' ? `Deactivate ${s.name}` : `Activate ${s.name}`}
                            tooltip={s.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                            tone={s.status === 'ACTIVE' ? 'orange' : 'green'}
                            disabled={statusBusy}
                            onClick={() => toggleStatus(s)}
                          />
                          <IconButton icon={Trash2} size={16} label={`Delete ${s.name}`} tooltip="Delete student" tone="red" onClick={() => setDeleteTarget(s)} />
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <Empty title="No students found" description="Add students or import your school register to get started." />
          )}
          <Pager page={page} total={query.data?.total} onChange={setPage} />
        </DataState>
      </section>

      {edit && (
        <Modal title={edit._id ? 'Edit student' : 'Add student'} onClose={() => setEdit(null)}>
          <StudentForm student={edit._id ? edit : null} onClose={() => setEdit(null)} onSave={query.reload} />
        </Modal>
      )}

      {view && (
        <Modal title="Student profile" onClose={() => setView(null)}>
          <div className="student-summary">
            <Avatar name={view.name} photo={view.photo} large />
            <div>
              <h2>{view.name}</h2>
              <p>{view.admissionNumber} · Class {view.className}-{view.section}</p>
              <Badge value={view.status} />
            </div>
          </div>
          <dl>
            {fields.filter((f) => !['name', 'className', 'section'].includes(f[0])).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{view[key] || '—'}</dd>
              </div>
            ))}
          </dl>
          <div className="actions">
            {can(user, 'passes.create') && (
              <Link className="button primary" to={`/gatepasses/new?student=${view._id}`}>
                <TicketPlus size={16} /> Create gate pass
              </Link>
            )}
            {admin && (
              <button
                className="button danger"
                onClick={() => {
                  setDeleteTarget(view);
                  setView(null);
                }}
              >
                <Trash2 size={16} /> Delete student
              </button>
            )}
          </div>
        </Modal>
      )}

      {bulkOpen && (
        <Modal title={bulkResult ? 'Bulk delete result' : 'Delete selected students?'} onClose={() => !deleting && setBulkOpen(false)}>
          {bulkResult ? (
            <>
              <p role="status">{bulkResult.deleted} students deleted. {bulkResult.failed.length} could not be deleted.</p>
              {bulkResult.failed.length > 0 && (
                <ul>
                  {bulkResult.failed.map((s) => (
                    <li key={s._id}><strong>{s.name} ({s.admissionNumber})</strong>: {s.error}</li>
                  ))}
                </ul>
              )}
              <div className="form-footer">
                <button className="button secondary" onClick={() => setBulkOpen(false)}>Close</button>
              </div>
            </>
          ) : (
            <>
              <p>Permanently delete these {selected.length} students? This cannot be undone. Gate passes and audit history are retained. Students with active passes cannot be deleted.</p>
              <ul>
                {selected.map((s) => (
                  <li key={s._id}>{s.name} · {s.admissionNumber} · {s.className}-{s.section}</li>
                ))}
              </ul>
              <div className="form-footer">
                <button className="button secondary" disabled={deleting} onClick={() => setBulkOpen(false)}>Cancel</button>
                <button className="button danger" disabled={deleting} onClick={removeSelected}>
                  {deleting ? 'Deleting…' : `Delete ${selected.length} students permanently`}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="Delete student permanently?" onClose={() => !deleting && setDeleteTarget(null)}>
          <p>Are you sure you want to permanently remove <strong>{deleteTarget.name}</strong>?</p>
          <p className="muted">This deletes the student record. Existing gate passes and audit history will be retained. This action cannot be undone.</p>
          <div className="form-footer">
            <button type="button" className="button secondary" disabled={deleting} onClick={() => setDeleteTarget(null)}>
              {deleting && <AppLoader inline label="Cancelling" />}No, keep student
            </button>
            <button type="button" className="button danger" disabled={deleting} onClick={removeStudent}>
              {deleting && <AppLoader inline label="Deleting" />}Yes, delete permanently
            </button>
          </div>
        </Modal>
      )}

      {bulkPhotosOpen && (
        <BulkPhotoUploadModal
          onClose={() => setBulkPhotosOpen(false)}
          onComplete={() => query.reload()}
        />
      )}
    </>
  );
}
