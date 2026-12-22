import { useRef, useState } from 'react';
import { unzip } from 'fflate';
import {
  Images, FileArchive, CheckCircle2, AlertTriangle, Upload, XCircle, Loader2
} from 'lucide-react';
import { api, post, message } from '../services/api';
import { Modal, act } from './UI';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const BATCH_SIZE = 10;

function extractStem(entryPath) {
  const normalized = String(entryPath || '').replace(/\\/g, '/');
  if (!normalized || normalized.endsWith('/')) return null;
  if (normalized.includes('__MACOSX/')) return null;
  const base = normalized.split('/').pop() || '';
  if (!base || base.startsWith('.') || base.startsWith('._')) return null;
  if (!IMAGE_EXT_RE.test(base)) return null;
  const stem = base.replace(IMAGE_EXT_RE, '').trim();
  return stem ? { base, stem } : null;
}

function mimeForName(name) {
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function parseZipFile(file) {
  return new Promise((resolve, reject) => {
    file
      .arrayBuffer()
      .then((buf) => {
        unzip(new Uint8Array(buf), (err, files) => {
          if (err) return reject(err);
          resolve(files || {});
        });
      })
      .catch(reject);
  });
}

async function optimizeImageBlob(bytes, filename) {
  const rawBlob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mimeForName(filename) });
  // Small images (< 250 KB) already fit easily; downscale large camera photos in-browser for fast batch uploads.
  if (rawBlob.size <= 250 * 1024 || typeof createImageBitmap !== 'function') {
    return { blob: rawBlob, ext: filename.split('.').pop() || 'jpg' };
  }
  try {
    const bitmap = await createImageBitmap(rawBlob);
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close?.();
      return { blob: rawBlob, ext: filename.split('.').pop() || 'jpg' };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const compressed = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (compressed && compressed.size < rawBlob.size) {
      return { blob: compressed, ext: 'jpg' };
    }
  } catch {
    // Fall back cleanly to original bytes; server sharp will decode/resize.
  }
  return { blob: rawBlob, ext: filename.split('.').pop() || 'jpg' };
}

export default function BulkPhotoUploadModal({ onClose, onComplete }) {
  const [stage, setStage] = useState('idle'); // idle | scanning | ready | uploading | done
  const [error, setError] = useState('');
  const [overwrite, setOverwrite] = useState(true);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(true);
  const [scanSummary, setScanSummary] = useState(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState(null);
  const itemsRef = useRef([]);
  const cancelRef = useRef(false);

  async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setError('');
    setResult(null);
    setStage('scanning');
    cancelRef.current = false;

    try {
      const seen = new Map();
      let duplicateCount = 0;
      let ignoredCount = 0;

      for (const f of files) {
        if (f.name.toLowerCase().endsWith('.zip')) {
          const entries = await parseZipFile(f);
          for (const [entryPath, data] of Object.entries(entries)) {
            if (entryPath.endsWith('/') || entryPath.includes('__MACOSX/')) continue;
            const parsed = extractStem(entryPath);
            if (!parsed) {
              if (!entryPath.split('/').pop()?.startsWith('.')) ignoredCount++;
              continue;
            }
            const key = parsed.stem.toLowerCase();
            if (seen.has(key)) {
              duplicateCount++;
              continue;
            }
            seen.set(key, { ...parsed, bytes: data });
          }
        } else {
          const parsed = extractStem(f.name);
          if (!parsed) {
            ignoredCount++;
            continue;
          }
          const key = parsed.stem.toLowerCase();
          if (seen.has(key)) {
            duplicateCount++;
            continue;
          }
          seen.set(key, { ...parsed, bytes: f });
        }
      }

      const extracted = Array.from(seen.values());
      if (!extracted.length) {
        setError('No .jpg, .png, or .webp images named by Admission Number were found in the selection.');
        setStage('idle');
        return;
      }

      const matchRes = await post('/students/match-admission-numbers', {
        admissionNumbers: extracted.map((x) => x.stem),
      });

      const matchedByStem = new Map(
        (matchRes.matched || []).map((m) => [String(m.stem).toLowerCase(), m]),
      );
      const matchedItems = extracted
        .filter((x) => matchedByStem.has(x.stem.toLowerCase()))
        .map((x) => ({
          ...x,
          student: matchedByStem.get(x.stem.toLowerCase()),
        }));

      itemsRef.current = matchedItems;
      setScanSummary({
        totalImages: extracted.length,
        matchedCount: matchedItems.length,
        alreadyHavePhoto: matchedItems.filter((x) => x.student?.hasPhoto).length,
        unmatched: matchRes.unmatched || [],
        duplicateCount,
        ignoredCount,
      });
      setStage('ready');
    } catch (e) {
      setError(e?.response ? message(e) : (e?.message || 'Unable to read the selected ZIP or image files.'));
      setStage('idle');
    }
  }

  async function startUpload() {
    const queue = overwrite
      ? itemsRef.current
      : itemsRef.current.filter((item) => !item.student?.hasPhoto);
    if (!queue.length) {
      setError('All matched students already have photos and overwrite is unchecked.');
      return;
    }

    setError('');
    setStage('uploading');
    setOverwriteConfirmed(overwrite);
    cancelRef.current = false;
    setProgress({ done: 0, total: queue.length });

    const totals = { updated: [], skipped: [], failed: [] };

    for (let i = 0; i < queue.length; i += BATCH_SIZE) {
      if (cancelRef.current) break;
      const slice = queue.slice(i, i + BATCH_SIZE);
      const form = new FormData();
      const admissions = [];

      for (const entry of slice) {
        const { blob, ext } = await optimizeImageBlob(entry.bytes, entry.base);
        admissions.push(entry.student?.admissionNumber || entry.stem);
        form.append('files', blob, `${entry.stem}.${ext}`);
      }
      form.append('admissions', JSON.stringify(admissions));
      form.append('overwrite', overwrite ? 'true' : 'false');

      try {
        const res = await api.post('/students/bulk-photos', form, { timeout: 90000 });
        const d = res?.data?.data || {};
        if (d.updated) totals.updated.push(...d.updated);
        if (d.skipped) totals.skipped.push(...d.skipped);
        if (d.failed) totals.failed.push(...d.failed);
      } catch (e) {
        const errMsg = message(e);
        for (const entry of slice) {
          totals.failed.push({ stem: entry.stem, error: errMsg });
        }
      }
      setProgress({ done: Math.min(queue.length, i + slice.length), total: queue.length });
    }

    setResult(totals);
    setStage('done');
    if (totals.updated.length > 0) {
      act(() => Promise.resolve(totals), `Uploaded ${totals.updated.length} student photo(s)`);
      onComplete?.();
    }
  }

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const uploadTargetCount = scanSummary
    ? overwrite
      ? scanSummary.matchedCount
      : Math.max(0, scanSummary.matchedCount - scanSummary.alreadyHavePhoto)
    : 0;

  return (
    <Modal
      title="Bulk upload student photos"
      onClose={() => {
        if (stage === 'uploading') return;
        onClose();
      }}
    >
      <div style={{ display: 'grid', gap: '16px' }}>
        <div className="note" style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
          <Images size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '12px', lineHeight: 1.55 }}>
            <strong>How naming works:</strong> Name each photo with the student’s <strong>Admission Number</strong> (for example <code>150.jpg</code> or <code>261001.png</code>). Upload a single <code>.zip</code> archive (even with class folders inside) or select multiple images directly. Photos are automatically compressed and stored on Cloudinary.
          </div>
        </div>

        {error && (
          <div className="error-box" role="alert" style={{ padding: '12px 14px', fontSize: '13px' }}>
            {error}
          </div>
        )}

        {(stage === 'idle' || stage === 'ready') && (
          <label
            style={{
              display: 'grid',
              placeItems: 'center',
              gap: '8px',
              padding: '26px 16px',
              border: '2px dashed var(--srps-border-strong)',
              borderRadius: '14px',
              background: 'var(--srps-surface-alt)',
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            <FileArchive size={28} style={{ color: 'var(--srps-blue)' }} />
            <strong>{scanSummary ? 'Choose another ZIP or image set' : 'Select student photos (.zip, .jpg, .png)'}</strong>
            <span className="small muted">Extracted cleanly in your browser — large ZIP files won’t hit server size limits.</span>
            <input
              type="file"
              hidden
              multiple
              accept=".zip,.jpg,.jpeg,.png,.webp"
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        )}

        {stage === 'scanning' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', padding: '24px' }}>
            <Loader2 size={20} className="spin" />
            <span>Extracting ZIP and matching Admission Numbers…</span>
          </div>
        )}

        {stage === 'ready' && scanSummary && (
          <div style={{ display: 'grid', gap: '12px' }}>
            <div className="wizard-kv-grid">
              <div className="wizard-kv-item">
                <span>VALID IMAGES FOUND</span>
                <strong>{scanSummary.totalImages}</strong>
              </div>
              <div className="wizard-kv-item">
                <span>MATCHED STUDENTS</span>
                <strong style={{ color: 'var(--srps-green-ink)' }}>{scanSummary.matchedCount}</strong>
              </div>
              <div className="wizard-kv-item">
                <span>UNMATCHED FILES</span>
                <strong style={{ color: scanSummary.unmatched.length ? 'var(--srps-orange-ink)' : 'var(--srps-muted)' }}>
                  {scanSummary.unmatched.length}
                </strong>
              </div>
            </div>

            {scanSummary.alreadyHavePhoto > 0 && (
              <label className="checkbox" style={{ fontSize: '13px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="checkbox"
                  checked={overwrite}
                  onChange={(e) => setOverwrite(e.target.checked)}
                />
                Replace existing photos ({scanSummary.alreadyHavePhoto} matched student(s) already have a photo)
              </label>
            )}

            {scanSummary.unmatched.length > 0 && (
              <details
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--srps-border)',
                  background: 'var(--srps-surface-alt)',
                  fontSize: '12px',
                }}
              >
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                  View {scanSummary.unmatched.length} unmatched filename(s) (will be skipped)
                </summary>
                <p className="muted" style={{ marginTop: '8px', wordBreak: 'break-word' }}>
                  {scanSummary.unmatched.slice(0, 60).join(', ')}
                  {scanSummary.unmatched.length > 60 ? ` … (+${scanSummary.unmatched.length - 60} more)` : ''}
                </p>
              </details>
            )}
          </div>
        )}

        {stage === 'uploading' && (
          <div style={{ display: 'grid', gap: '10px', padding: '12px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 600 }}>
              <span>Uploading photos to Cloudinary…</span>
              <span>{progress.done} / {progress.total} ({pct}%)</span>
            </div>
            <div
              style={{
                height: '10px',
                borderRadius: '999px',
                background: 'var(--srps-surface-alt)',
                border: '1px solid var(--srps-border)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, var(--srps-blue), var(--srps-green))',
                  transition: 'width 0.25s ease',
                }}
              />
            </div>
            <button
              type="button"
              className="button secondary small"
              onClick={() => {
                cancelRef.current = true;
              }}
              style={{ justifySelf: 'start' }}
            >
              Stop remaining batches
            </button>
          </div>
        )}

        {stage === 'done' && result && (
          <div style={{ display: 'grid', gap: '12px' }}>
            <div className="wizard-kv-grid">
              <div className="wizard-kv-item">
                <span>UPDATED PHOTOS</span>
                <strong style={{ color: 'var(--srps-green-ink)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <CheckCircle2 size={14} /> {result.updated.length}
                </strong>
              </div>
              <div className="wizard-kv-item">
                <span>SKIPPED</span>
                <strong style={{ color: 'var(--srps-orange-ink)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <AlertTriangle size={14} /> {result.skipped.length + (overwriteConfirmed ? 0 : scanSummary?.alreadyHavePhoto || 0)}
                </strong>
              </div>
              <div className="wizard-kv-item">
                <span>FAILED</span>
                <strong style={{ color: result.failed.length ? 'var(--srps-red-ink)' : 'var(--srps-muted)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <XCircle size={14} /> {result.failed.length}
                </strong>
              </div>
            </div>

            {result.failed.length > 0 && (
              <details
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--srps-border)',
                  background: 'var(--srps-red-soft)',
                  fontSize: '12px',
                }}
              >
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                  {result.failed.length} photo(s) failed — click to view details
                </summary>
                <ul style={{ margin: '8px 0 0', paddingLeft: '18px' }}>
                  {result.failed.slice(0, 30).map((f, idx) => (
                    <li key={`${f.stem}-${idx}`}><strong>{f.stem}:</strong> {f.error}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="form-footer">
          <button
            type="button"
            className="button secondary"
            disabled={stage === 'uploading'}
            onClick={onClose}
          >
            {stage === 'done' ? 'Close' : 'Cancel'}
          </button>
          {stage === 'ready' && (
            <button
              type="button"
              className="button primary"
              disabled={uploadTargetCount === 0}
              onClick={startUpload}
            >
              <Upload size={16} /> Upload {uploadTargetCount} matched photo{uploadTargetCount === 1 ? '' : 's'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
