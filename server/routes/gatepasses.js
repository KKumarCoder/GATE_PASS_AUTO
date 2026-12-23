import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { BusDriver, GateEvent, GatePass, DeletedGatePass, GatePassDailyLock, OTPVerification, Notification, Student, SystemSetting, VisitorPass, StaffPass, StaffMember, User } from '../models/index.js';
import { authenticate, requirePermission, enforceGate, can } from '../middleware/auth.js';
import { validate, passSchema, objectId, text, pageNumber, phone } from '../validators/index.js';
import { wrap, ok, assert, transaction, number, event, audit, token, hash, escapeRegex } from '../utils/core.js';
import { assignQR, qrImage, qrUrl, parentPassUrl } from '../services/qr/qr.service.js';
import { sendOTP, verifyOTP, parentVerified } from '../services/otp/otp.service.js';
import { notifyPass } from '../services/whatsapp/whatsapp.service.js';
import { passPDF } from '../services/pdf/pdf.service.js';
import { sendBusDriverExitNotice } from '../services/bus-driver-notification.service.js';
import { env, isConsoleOTPEnabled } from '../config/env.js';
import { schoolTime, recurringExitIssue, validityDates } from '../../shared/recurring.mjs';
const publicRecurrence = pass => pass.recurring?.enabled ? { enabled: true, period: pass.recurring.period, endDate: pass.recurring.endDate, exitTime: pass.recurring.exitTime, startDate: pass.passDate } : undefined;
export const parentRouter = Router();
const parentLimit = rateLimit({ windowMs: 15 * 60000, limit: 20, message: { success: false, message: 'Too many verification attempts.', data: {} } });
parentRouter.use(parentLimit);
parentRouter.get('/pass/:token', wrap(async (req, res) => {
  z.string().length(64).parse(req.params.token); const pass = await GatePass.findOne({ 'qr.shareTokenHash': hash(req.params.token), status: { $in: ['READY_FOR_EXIT', 'EXITED', 'RETURNED', 'NO_RETURN_REQUIRED'] }, expiresAt: { $gt: new Date() } }).populate('student').populate('approval.approvedBy', 'name');
  assert(pass, 404, 'This digital pass is expired, cancelled, or unavailable.'); const settings = await SystemSetting.findOne({ key: 'school' });
  ok(res, { schoolName: settings?.schoolName || 'Shree Ram Public School', address: settings?.address, passNumber: pass.gatePassNumber, student: pass.student?.name || 'Student record deleted', className: pass.student ? `${pass.student.className}-${pass.student.section}` : 'Unavailable', admissionNumber: pass.student?.admissionNumber || 'Unavailable', reason: pass.reason, guardian: pass.guardian.name, status: pass.status, requestedExit: pass.timing.requestedExit, expectedReturn: pass.timing.expectedReturn, approvedBy: pass.approval.approvedBy?.name, parentVerified: pass.parentVerification.verified, recurring: publicRecurrence(pass), expiresAt: pass.expiresAt, qr: await qrImage(pass) });
}));
parentRouter.get('/:token', wrap(async (req, res) => {
  z.string().length(64).parse(req.params.token);
  const pass = await GatePass.findOne({ approvalLinkHash: hash(req.params.token), approvalLinkExpires: { $gt: new Date() }, expiresAt: { $gt: new Date() }, status: 'PARENT_VERIFICATION_PENDING' }).populate('student');
  assert(pass, 404, 'Approval link is invalid, expired, or already used.');
  ok(res, { student: pass.student.name, className: `${pass.student.className}-${pass.student.section}`, reason: pass.reason, requestedExit: pass.timing.requestedExit, passNumber: pass.gatePassNumber, guardian: pass.guardian.name, recurring: publicRecurrence(pass) });
}));
parentRouter.post('/:token', validate(z.object({ decision: z.enum(['approve', 'reject']) }).strict()), wrap(async (req, res) => {
  z.string().length(64).parse(req.params.token);
  const pass = await transaction(async session => {
    const pass = await GatePass.findOne({ approvalLinkHash: hash(req.params.token), approvalLinkExpires: { $gt: new Date() }, expiresAt: { $gt: new Date() }, status: 'PARENT_VERIFICATION_PENDING' }).select('+approvalLinkHash').session(session);
    assert(pass, 400, 'Approval link is invalid, expired, or already used.');
    if (req.body.decision === 'approve') await parentVerified(req, pass, 'SECURE_LINK', session);
    else { pass.status = 'REJECTED'; pass.approval = { status: 'REJECTED', rejectionReason: 'Declined by parent' }; pass.approvalLinkHash = undefined; await pass.save({ session }); await event(req, pass, 'PASS_REJECTED', session); }
    return pass;
  }); await notifyPass(pass, req.body.decision === 'approve' ? 'PARENT_VERIFIED' : 'GATE_PASS_REJECTED'); ok(res, {}, 'Your decision has been recorded.');
}));
const router = Router(); router.use(authenticate);
const populate = [{ path: 'student' }, { path: 'requestedBy', select: 'name role' }, { path: 'approval.approvedBy', select: 'name' }];
const scoped = req => req.user.role === 'TEACHER' && !can(req.user, 'passes.approve') ? { requestedBy: req.user._id } : {};
function schoolDate(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}-${parts.find(part => part.type === 'day').value}`;
}
async function findPass(req) {
  objectId.parse(req.params.id); const pass = await GatePass.findOne({ _id: req.params.id, ...scoped(req) }).populate(populate); assert(pass, 404, 'Gate pass not found.'); return pass;
}
async function logScannerDenial(req, session, { pass, eventType, message }) {
  await GateEvent.create([{
    gatePassId: pass?._id, studentId: pass?.student?._id || pass?.student, entityId: pass?._id,
    entityType: 'GatePass', eventType, performedBy: req.user._id, ip: req.ip, gate: req.body.gate,
    device: (req.get('user-agent') || '').slice(0, 300),
  }], { session });
  await audit(req, eventType, pass?._id, { gate: req.body.gate, reason: message, source: 'QR_SCANNER' }, session);
}
function scannerDenial(res, status, message, eventType) {
  return res.status(status).json({ success: false, status: 'EXIT_DENIED', reason: eventType, message, data: {} });
}
router.get('/', requirePermission('passes.view'), wrap(async (req, res) => {
  const type = String(req.query.type || 'student').toLowerCase();
  const deleted = req.query.deleted === 'true';
  assert(!deleted || can(req.user, 'passes.approve'), 403, 'Only administrators can view deleted passes.');
  const query = { ...scoped(req) };
  if (req.query.status) query.status = String(req.query.status);
  if (req.query.from || req.query.to) {
    query['timing.requestedExit'] = {};
    for (const key of ['from', 'to']) if (req.query[key]) {
      const value = req.query[key];
      assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 400, 'Use YYYY-MM-DD dates.');
      const calendar = new Date(`${value}T00:00:00.000Z`);
      assert(!Number.isNaN(+calendar) && calendar.toISOString().slice(0, 10) === value, 400, 'Invalid calendar date.');
      const startOfDay = new Date(`${value}T00:00:00.000+05:30`);
      query['timing.requestedExit'][key === 'from' ? '$gte' : '$lt'] = key === 'from' ? startOfDay : new Date(startOfDay.getTime() + 86400000);
    }
    assert(!query['timing.requestedExit'].$gte || !query['timing.requestedExit'].$lt || query['timing.requestedExit'].$gte < query['timing.requestedExit'].$lt, 400, 'From date must not be after to date.');
  }
  const page = pageNumber.parse(req.query.page), limit = z.coerce.number().int().min(5).max(100).default(30).parse(req.query.limit);

  if (type === 'staff') {
    const staffQuery = can(req.user, 'staff.approve') || can(req.user, 'staff.move') ? {} : { staff: req.user._id };
    if (req.query.status) {
      const validStatuses = ['REQUESTED', 'APPROVED', 'EXITED', 'RETURNED'];
      if (validStatuses.includes(req.query.status)) staffQuery.status = req.query.status;
      else staffQuery._id = null;
    }
    if (req.query.q) {
      const reg = { $regex: escapeRegex(String(req.query.q).slice(0, 100)), $options: 'i' };
      const [members, users] = await Promise.all([
        StaffMember.find({ $or: [{ name: reg }, { employeeId: reg }] }).select('_id'),
        User.find({ $or: [{ name: reg }, { employeeId: reg }] }).select('_id'),
      ]);
      const matchedIds = [...members, ...users].map(m => m._id);
      staffQuery.$or = [{ passNumber: reg }, { staff: { $in: matchedIds } }, { employeeId: reg }];
    }
    if (query['timing.requestedExit']) {
      staffQuery.createdAt = {};
      if (query['timing.requestedExit'].$gte) staffQuery.createdAt.$gte = query['timing.requestedExit'].$gte;
      if (query['timing.requestedExit'].$lt) staffQuery.createdAt.$lt = query['timing.requestedExit'].$lt;
    }
    const [staffRecords, totalStaff] = await Promise.all([
      StaffPass.find(staffQuery).populate('staff', 'name employeeId photo active designation staffRole').populate('approvedBy', 'name').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      StaffPass.countDocuments(staffQuery)
    ]);
    const items = staffRecords.map(p => ({
      ...p,
      passType: 'STAFF',
      gatePassNumber: p.passNumber,
      timing: { requestedExit: p.createdAt, actualExit: p.exitTime, expectedReturn: p.expectedReturn, actualReturn: p.returnTime }
    }));
    return ok(res, { items, total: totalStaff, page, limit });
  }

  if (req.query.q) {
    const rawQ = String(req.query.q).trim().slice(0, 100);
    if (rawQ) {
      const reg = { $regex: escapeRegex(rawQ), $options: 'i' };
      const studentMatches = await Student.find({ $or: [{ admissionNumber: reg }, { name: reg }, { primaryMobile: reg }, { fatherName: reg }, { rollNumber: reg }] }).select('_id').lean();
      const studentIds = studentMatches.map(s => s._id);
      query.$or = [{ gatePassNumber: reg }, { student: { $in: studentIds } }, { 'guardian.name': reg }, { 'guardian.mobile': reg }];
    }
  }

  if (type === 'all' && !deleted) {
    const staffQuery = can(req.user, 'staff.approve') || can(req.user, 'staff.move') ? {} : { staff: req.user._id };
    if (req.query.status) {
      const validStatuses = ['REQUESTED', 'APPROVED', 'EXITED', 'RETURNED'];
      if (validStatuses.includes(req.query.status)) staffQuery.status = req.query.status;
      else staffQuery._id = null;
    }
    if (req.query.q) {
      const reg = { $regex: escapeRegex(String(req.query.q).slice(0, 100)), $options: 'i' };
      const [members, users] = await Promise.all([
        StaffMember.find({ $or: [{ name: reg }, { employeeId: reg }] }).select('_id'),
        User.find({ $or: [{ name: reg }, { employeeId: reg }] }).select('_id'),
      ]);
      const matchedIds = [...members, ...users].map(m => m._id);
      staffQuery.$or = [{ passNumber: reg }, { staff: { $in: matchedIds } }, { employeeId: reg }];
    }
    if (query['timing.requestedExit']) {
      staffQuery.createdAt = {};
      if (query['timing.requestedExit'].$gte) staffQuery.createdAt.$gte = query['timing.requestedExit'].$gte;
      if (query['timing.requestedExit'].$lt) staffQuery.createdAt.$lt = query['timing.requestedExit'].$lt;
    }

    const [students, studentTotal, staffRecords, staffTotal] = await Promise.all([
      GatePass.find(query).populate(populate).sort({ createdAt: -1 }).limit(page * limit).lean(),
      GatePass.countDocuments(query),
      StaffPass.find(staffQuery).populate('staff', 'name employeeId photo active designation staffRole').populate('approvedBy', 'name').sort({ createdAt: -1 }).limit(page * limit).lean(),
      StaffPass.countDocuments(staffQuery)
    ]);

    const formattedStudents = students.map(p => ({ ...p, passType: 'STUDENT' }));
    const formattedStaff = staffRecords.map(p => ({
      ...p,
      passType: 'STAFF',
      gatePassNumber: p.passNumber,
      timing: { requestedExit: p.createdAt, actualExit: p.exitTime, expectedReturn: p.expectedReturn, actualReturn: p.returnTime }
    }));

    const qLower = String(req.query.q || '').trim().toLowerCase();
    const passRank = item => {
      if (!qLower) return 0;
      const num = String(item.gatePassNumber || item.passNumber || '').toLowerCase();
      const adm = String(item.student?.admissionNumber || item.staff?.employeeId || item.employeeId || '').toLowerCase();
      const nm = String(item.student?.name || item.staff?.name || '').toLowerCase();
      if (num === qLower || adm === qLower) return 4;
      if (adm.startsWith(qLower) || num.startsWith(qLower)) return 3;
      if (nm === qLower) return 2;
      if (nm.startsWith(qLower)) return 1;
      return 0;
    };
    const combined = [...formattedStudents, ...formattedStaff].sort((a, b) => passRank(b) - passRank(a) || new Date(b.createdAt) - new Date(a.createdAt));
    const items = combined.slice((page - 1) * limit, page * limit);
    return ok(res, { items, total: studentTotal + staffTotal, page, limit, studentTotal, staffTotal });
  }

  let items, total;
  if (deleted) {
    const { $or: orConds, ...otherFields } = query;
    const archivedQuery = Object.fromEntries(Object.entries(otherFields).map(([key, value]) => [`pass.${key}`, value]));
    if (orConds) {
      archivedQuery.$or = orConds.map(cond => Object.fromEntries(Object.entries(cond).map(([k, v]) => [`pass.${k}`, v])));
    }
    const records = await DeletedGatePass.find(archivedQuery).sort({ deletedAt: -1 }).skip((page - 1) * limit).limit(limit).lean();
    items = await GatePass.populate(records.map(record => ({ ...record.pass, deletedAt: record.deletedAt })), populate);
    total = await DeletedGatePass.countDocuments(archivedQuery);
  } else {
    [items, total] = await Promise.all([GatePass.find(query).populate(populate).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), GatePass.countDocuments(query)]);
  }
  const formattedItems = items.map(p => ({ ...p, passType: 'STUDENT' }));
  ok(res, { items: formattedItems, total, page, limit });
}));
router.post('/scan', requirePermission('gate.move'), validate(z.object({ token: z.string().regex(/^[a-fA-F0-9]{64}$/), gate: text.max(60) }).strict()), enforceGate, wrap(async (req, res) => {
  const settings = await SystemSetting.findOne({ key: 'school' });
  assert((settings?.gates || ['Main Gate']).includes(req.body.gate), 400, 'Select a configured school gate.');
  const tokenHash = hash(req.body.token), now = new Date();
  const outcome = await transaction(async session => {
    let pass = await GatePass.findOne({ 'qr.tokenHash': tokenHash }).session(session);
    let entityType = 'GatePass';
    if (!pass) {
      pass = await StaffPass.findOne({ 'qr.tokenHash': tokenHash }).session(session);
      if (pass) {
        pass = await StaffPass.findById(pass._id).populate('staff', 'name employeeId active').session(session);
        entityType = 'StaffPass';
      }
    }
    if (entityType === 'StaffPass') {
      let denial;
      if (['EXITED', 'RETURNED'].includes(pass.status)) denial = { status: 409, eventType: 'EXIT_DENIED_ALREADY_USED', message: 'Staff gate pass has already been used.' };
      else if (pass.status === 'REQUESTED') denial = { status: 409, eventType: 'EXIT_DENIED_NOT_APPROVED', message: 'Staff gate pass is awaiting administrator approval.' };
      else if (pass.status !== 'APPROVED') denial = { status: 409, eventType: 'EXIT_DENIED_NOT_APPROVED', message: 'Staff gate pass is not approved for exit.' };
      else if (pass.expectedReturn && pass.expectedReturn <= now) denial = { status: 409, eventType: 'EXIT_DENIED_EXPIRED', message: 'Staff gate pass has expired.' };
      else if (!pass.staff?.active) denial = { status: 409, eventType: 'EXIT_DENIED_STUDENT_INACTIVE', message: 'Staff member is inactive.' };
      if (denial) {
        await logScannerDenial(req, session, { pass, eventType: denial.eventType, message: denial.message });
        return { denial };
      }
      const updated = await StaffPass.findOneAndUpdate(
        { _id: pass._id, status: 'APPROVED', $or: [{ expectedReturn: null }, { expectedReturn: { $gt: now } }] },
        { $set: { status: 'EXITED', exitTime: now } },
        { new: true, session }
      );
      if (!updated) {
        return { denial: { status: 409, eventType: 'EXIT_DENIED_NOT_APPROVED', message: 'Staff gate pass is no longer valid for exit.' } };
      }
      await event(req, updated, 'STAFF_EXIT', session, 'StaffPass');
      await audit(req, 'STAFF_EXIT_ALLOWED', updated._id, { gate: req.body.gate, source: 'QR_SCANNER' }, session);
      return { staffPassId: updated._id };
    }
    let denial;
    if (!pass) denial = { status: 404, eventType: 'EXIT_DENIED_INVALID', message: 'Invalid Gate Pass.' };
    else if (['EXITED', 'RETURNED', 'NO_RETURN_REQUIRED'].includes(pass.status)) denial = { status: 409, eventType: 'EXIT_DENIED_ALREADY_USED', message: 'Gate Pass has already been used.' };
    else if (pass.status === 'CANCELLED') denial = { status: 409, eventType: 'EXIT_DENIED_CANCELLED', message: 'Gate Pass has been cancelled.' };
    else if (pass.status === 'REJECTED') denial = { status: 409, eventType: 'EXIT_DENIED_REJECTED', message: 'Gate Pass was rejected.' };
    else if (pass.status === 'EXPIRED' || pass.expiresAt <= now) denial = { status: 409, eventType: 'EXIT_DENIED_EXPIRED', message: 'Gate Pass has expired.' };
    else if (pass.status !== 'READY_FOR_EXIT') denial = { status: 409, eventType: 'EXIT_DENIED_NOT_APPROVED', message: 'Gate Pass is not approved for exit.' };
    else if (recurringExitIssue(pass, now)) denial = { status: 409, eventType: pass.recurring.lastExitDate === schoolDate(now) ? 'EXIT_DENIED_ALREADY_USED' : 'EXIT_DENIED_TOO_EARLY', message: recurringExitIssue(pass, now) };
    else if (pass.timing.requestedExit > now) denial = { status: 409, eventType: 'EXIT_DENIED_TOO_EARLY', message: 'The approved exit time has not arrived.' };
    else if (pass.parentVerification.method === 'DEVELOPMENT_OTP' && !isConsoleOTPEnabled()) denial = { status: 409, eventType: 'EXIT_DENIED_DEVELOPMENT_PASS', message: 'A development-verified pass cannot authorize exit in production.' };
    else if (!await Student.exists({ _id: pass.student, status: 'ACTIVE' }).session(session)) denial = { status: 409, eventType: 'EXIT_DENIED_STUDENT_INACTIVE', message: 'Student is no longer active. Contact administration.' };
    if (denial) {
      await logScannerDenial(req, session, { pass, eventType: denial.eventType, message: denial.message });
      return { denial };
    }
    const updated = await GatePass.findOneAndUpdate(
      { _id: pass._id, status: 'READY_FOR_EXIT', expiresAt: { $gt: now }, 'timing.requestedExit': { $lte: now }, ...(pass.recurring?.enabled ? { 'recurring.lastExitDate': { $ne: schoolDate(now) } } : {}) },
      { $set: { status: pass.recurring?.enabled ? 'READY_FOR_EXIT' : pass.timing.expectedReturn ? 'EXITED' : 'NO_RETURN_REQUIRED', 'timing.actualExit': now, 'timing.exitGate': req.body.gate, ...(pass.recurring?.enabled ? { 'recurring.lastExitDate': schoolDate(now), ...(pass.busNumber ? { busDriverNoticeStatus: 'PENDING', busDriverWhatsAppStatus: 'PENDING' } : {}) } : {}) }, ...(pass.recurring?.enabled ? { $push: { 'recurring.exits': { date: schoolDate(now), exitedAt: now, gate: req.body.gate, performedBy: req.user._id } } } : {}) },
      { new: true, session },
    );
    if (!updated) {
      const latest = await GatePass.findById(pass._id).session(session);
      const repeated = latest && ['EXITED', 'RETURNED', 'NO_RETURN_REQUIRED'].includes(latest.status);
      const failed = { status: 409, eventType: repeated ? 'EXIT_DENIED_ALREADY_USED' : 'EXIT_DENIED_NOT_APPROVED', message: repeated ? 'Gate Pass has already been used.' : 'Gate Pass is no longer valid for exit.' };
      await logScannerDenial(req, session, { pass: latest || pass, eventType: failed.eventType, message: failed.message });
      return { denial: failed };
    }
    await event(req, updated, 'EXIT', session);
    await audit(req, 'EXIT_ALLOWED', updated._id, { gate: req.body.gate, source: 'QR_SCANNER', device: (req.get('user-agent') || '').slice(0, 300) }, session);
    return { passId: updated._id };
  });
  if (outcome.denial) return scannerDenial(res, outcome.denial.status, outcome.denial.message, outcome.denial.eventType);
  if (outcome.staffPassId) {
    const pass = await StaffPass.findById(outcome.staffPassId).populate('staff', 'name employeeId');
    return ok(res, { status: 'EXIT_ALLOWED', staff: { name: pass.staff?.name || 'Staff record deleted', employeeId: pass.staff?.employeeId || 'Unavailable', department: pass.department || 'Staff' }, gatePass: { passId: pass._id, passNumber: pass.passNumber, reason: pass.reason, exitTime: pass.exitTime, gate: req.body.gate, status: pass.status } });
  }
  const pass = await GatePass.findById(outcome.passId).populate('student').populate('approval.approvedBy', 'name');
  const parentNotice = await notifyPass(pass, 'STUDENT_EXITED');
  const busDriverNotice = pass.busNumber ? await sendBusDriverExitNotice(pass._id, req.body.gate) : undefined;
  ok(res, { status: 'EXIT_ALLOWED', student: { name: pass.student?.name || 'Student record deleted', admissionNo: pass.student?.admissionNumber || 'Unavailable', className: pass.student?.className || 'Unavailable', section: pass.student?.section || 'Unavailable' }, gatePass: { passId: pass._id, passNumber: pass.gatePassNumber, reason: pass.reason, exitTime: pass.timing.actualExit, gate: pass.timing.exitGate, status: pass.status, parentWhatsAppStatus: parentNotice?.parentWhatsAppStatus || pass.parentWhatsAppStatus, busDriverNoticeStatus: busDriverNotice?.status || pass.busDriverNoticeStatus, busDriverWhatsAppStatus: busDriverNotice?.whatsappStatus || pass.busDriverWhatsAppStatus } });
}));
router.post('/', requirePermission('passes.create'), validate(passSchema), wrap(async (req, res) => {
  const input = req.body; const emergency = input.requestType === 'EMERGENCY';
  const passDate = schoolDate(new Date(input.requestedExit));
  const recurring = input.recurrence !== 'SINGLE';
  let dates = [passDate];
  if (recurring) {
    const end = new Date(`${input.validUntil}T00:00:00Z`);
    assert(!Number.isNaN(+end) && end.toISOString().slice(0, 10) === input.validUntil, 400, 'Invalid last valid date.');
    const days = (end - new Date(`${passDate}T00:00:00Z`)) / 86400000 + 1;
    assert(days >= 1 && days <= (input.recurrence === 'WEEKLY' ? 7 : 31), 400, 'Validity must be 1–7 days for weekly or 1–31 days for monthly passes.');
    dates = validityDates(passDate, input.validUntil);
  }
  const settings = await SystemSetting.findOne({ key: 'school' });
  assert(!emergency || (can(req.user, 'passes.emergency') && settings?.emergencyEnabled !== false && input.emergency), 403, 'Emergency passes require an administrator, authority and parent contact record.');
  assert(new Date(input.requestedExit).getTime() > Date.now() - 5 * 60000, 400, 'Requested exit must be in the future.');
  assert(new Date(input.requestedExit).getTime() < Date.now() + 30 * 86400000, 400, 'Requested exit must be within 30 days.');
  const pass = await transaction(async session => {
    const student = await Student.findOne({ _id: input.student, status: 'ACTIVE' }).session(session); assert(student, 404, 'Active student not found.');
    const sameDayPass = await GatePass.exists({
      student: student._id, $or: [
        { passDate: { $in: dates } },
        { passDate: { $exists: false }, $expr: { $in: [{ $dateToString: { format: '%Y-%m-%d', date: '$timing.requestedExit', timezone: 'Asia/Kolkata' } }, dates] } },
      ]
    }).session(session);
    assert(!sameDayPass, 409, 'This student already has a gate pass for this date.');
    const deletedPass = await DeletedGatePass.exists({
      'pass.student': student._id, $or: [
        { 'pass.passDate': { $in: dates } },
        { 'pass.recurring.enabled': true, 'pass.passDate': { $lte: dates[dates.length - 1] }, 'pass.recurring.endDate': { $gte: dates[0] } },
      ]
    }).session(session);
    assert(!deletedPass, 409, 'A deleted gate pass exists for this date. Ask an administrator to restore it from Gate passes → Deleted passes.');
    await GatePassDailyLock.create(dates.map(date => ({ student: student._id, passDate: date })), { session, ordered: true });
    if (input.busNumber) assert(await BusDriver.exists({ busNumber: input.busNumber }).session(session), 400, 'Select a bus number from the configured driver list.');
    const [pass] = await GatePass.create([{
      gatePassNumber: await number('GP', session), student: student._id, passDate, recurring: recurring ? { enabled: true, period: input.recurrence, endDate: input.validUntil, exitTime: schoolTime(input.requestedExit), exits: [] } : undefined, busNumber: input.busNumber || undefined, busDriverNoticeStatus: input.busNumber ? 'PENDING' : undefined, busDriverWhatsAppStatus: input.busNumber ? 'PENDING' : undefined, requestedBy: req.user._id, requestType: input.requestType, reason: input.reason, guardian: input.guardian,
      timing: { requestedExit: input.requestedExit, expectedReturn: input.expectedReturn || undefined }, isEmergency: emergency,
      emergency: emergency ? { ...input.emergency, overrideBy: req.user._id } : undefined, status: 'DRAFT', parentVerification: input.skipParentVerification ? { required: false, verified: false, method: 'MANUAL_OVERRIDE', skipReason: input.verificationSkipReason, skippedBy: req.user._id, skippedAt: new Date() } : { required: true, verified: false }, approval: { status: 'PENDING' }, expiresAt: recurring ? new Date(`${input.validUntil}T23:59:59.999+05:30`) : new Date(new Date(input.requestedExit).getTime() + (settings?.validityHours || 8) * 3600000)
    }], { session });
    await event(req, pass, 'PASS_CREATED', session);
    pass.status = emergency || input.skipParentVerification ? 'ADMIN_APPROVAL_PENDING' : 'PARENT_VERIFICATION_PENDING';
    if (input.skipParentVerification) { await event(req, pass, 'PARENT_VERIFICATION_SKIPPED', session); await audit(req, 'PARENT_VERIFICATION_SKIPPED', pass._id, { reason: input.verificationSkipReason }, session); }
    if (emergency) { pass.parentVerification.method = 'EMERGENCY_OVERRIDE'; await event(req, pass, 'EMERGENCY_OVERRIDE', session); }
    await pass.save({ session }); await event(req, pass, pass.status, session); return pass;
  }).catch(error => {
    if (error.code === 11000 && error.keyPattern?.student && error.keyPattern?.passDate)
      assert(false, 409, 'This student already has a gate pass for this date.');
    throw error;
  }); await notifyPass(pass, 'GATE_PASS_REQUESTED'); ok(res, pass, 'Gate pass requested.', 201);
}));
router.delete('/:id', requirePermission('passes.approve'), wrap(async (req, res) => {
  objectId.parse(req.params.id);
  const pass = await transaction(async session => {
    const record = await GatePass.findById(req.params.id).session(session);
    assert(record, 404, 'Gate pass not found.');
    if (record.student && record.timing?.requestedExit) {
      const passDate = record.passDate || schoolDate(record.timing.requestedExit);
      await GatePassDailyLock.updateOne({ student: record.student, passDate }, { $setOnInsert: { student: record.student, passDate } }, { upsert: true, session });
    }
    const snapshot = record.toObject();
    // Pending parent approvals must use a newly issued OTP/link after restoration.
    delete snapshot.approvalLinkHash;
    delete snapshot.approvalLinkExpires;
    await DeletedGatePass.create([{ originalId: record._id, pass: snapshot, deletedBy: req.user._id, deletedAt: new Date() }], { session });
    await OTPVerification.deleteOne({ gatePass: record._id }, { session });
    await Notification.deleteMany({ gatePass: record._id }, { session });
    await record.deleteOne({ session });
    await audit(req, 'GATE_PASS_DELETED', record._id, { gatePassNumber: record.gatePassNumber, status: record.status }, session);
    return record.gatePassNumber;
  });
  ok(res, {}, `Gate pass ${pass} moved to Deleted passes. It can be restored by an administrator.`);
}));
router.post('/:id/restore', requirePermission('passes.approve'), wrap(async (req, res) => {
  objectId.parse(req.params.id);
  const restored = await transaction(async session => {
    const archived = await DeletedGatePass.findOne({ originalId: req.params.id }).session(session);
    assert(archived, 404, 'Deleted gate pass not found. It may already have been restored.');
    const snapshot = archived.pass;
    const start = snapshot.passDate || schoolDate(snapshot.timing.requestedExit);
    const end = snapshot.recurring?.enabled ? snapshot.recurring.endDate : start;
    const dates = validityDates(start, end);
    const active = await GatePass.find({ student: snapshot.student }).session(session);
    assert(!active.some(pass => {
      const first = pass.passDate || schoolDate(pass.timing.requestedExit);
      const last = pass.recurring?.enabled ? pass.recurring.endDate : first;
      return first <= end && last >= start;
    }), 409, 'Another gate pass exists for these dates. Restore was not applied.');
    for (const passDate of dates) await GatePassDailyLock.updateOne({ student: snapshot.student, passDate }, { $setOnInsert: { student: snapshot.student, passDate } }, { upsert: true, session });
    const [pass] = await GatePass.create([snapshot], { session });
    await DeletedGatePass.deleteOne({ _id: archived._id }, { session });
    await audit(req, 'GATE_PASS_RESTORED', pass._id, { gatePassNumber: pass.gatePassNumber, status: pass.status }, session);
    return pass;
  });
  ok(res, restored, 'Gate pass restored. Original validity and movement status are unchanged.');
}));
router.get('/guard/summary', requirePermission('gate.verify'), wrap(async (req, res) => {
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const todayStart = new Date(`${todayStr}T00:00:00+05:30`);
  const [studentToday, staffToday, studentPending, staffPending, studentExitsToday, staffExitsToday, recentStudentExits, recentStaffExits] = await Promise.all([
    GatePass.countDocuments({ createdAt: { $gte: todayStart }, deletedAt: null }),
    StaffPass.countDocuments({ createdAt: { $gte: todayStart } }),
    GatePass.countDocuments({ status: { $in: ['PARENT_VERIFICATION_PENDING', 'ADMIN_APPROVAL_PENDING'] }, deletedAt: null }),
    StaffPass.countDocuments({ status: 'REQUESTED' }),
    GatePass.countDocuments({ 'timing.actualExit': { $gte: todayStart }, deletedAt: null }),
    StaffPass.countDocuments({ exitTime: { $gte: todayStart } }),
    GatePass.find({ 'timing.actualExit': { $ne: null }, deletedAt: null })
      .populate('student', 'name admissionNumber className section photo')
      .populate('approval.approvedBy', 'name employeeId')
      .sort({ 'timing.actualExit': -1 })
      .limit(6)
      .lean(),
    StaffPass.find({ exitTime: { $ne: null } })
      .populate('staff', 'name employeeId department photo')
      .sort({ exitTime: -1 })
      .limit(4)
      .lean(),
  ]);
  const merged = [
    ...recentStudentExits.map(p => ({
      _id: String(p._id),
      type: 'student',
      passNumber: p.gatePassNumber,
      name: p.student?.name || 'Student',
      identifier: p.student?.admissionNumber || '',
      subline: p.student ? `Class ${p.student.className}-${p.student.section}` : '',
      photo: p.student?.photo || '',
      purpose: p.reason || p.requestType,
      exitTime: p.timing?.actualExit,
      gate: p.timing?.exitGate || 'Main Gate',
      guardName: p.approval?.approvedBy?.name || 'Gate Guard',
      status: 'ALLOWED',
    })),
    ...recentStaffExits.map(p => ({
      _id: String(p._id),
      type: 'staff',
      passNumber: p.passNumber || p.gatePassNumber || '',
      name: p.staff?.name || 'Staff',
      identifier: p.staff?.employeeId || '',
      subline: p.department || p.staff?.department || 'Staff',
      photo: p.staff?.photo || '',
      purpose: p.reason || 'Official Work',
      exitTime: p.exitTime,
      gate: p.exitGate || 'Main Gate',
      guardName: 'Gate Guard',
      status: 'ALLOWED',
    })),
  ]
    .sort((a, b) => new Date(b.exitTime) - new Date(a.exitTime))
    .slice(0, 6);

  ok(res, {
    totalToday: studentToday + staffToday,
    studentToday,
    staffToday,
    pending: studentPending + staffPending,
    exitsCompleted: studentExitsToday + staffExitsToday,
    recentScans: merged,
  });
}));
router.get('/verify/:token', requirePermission('gate.verify'), wrap(async (req, res) => {
  z.string().length(64).parse(req.params.token);
  let pass = await GatePass.findOne({ 'qr.tokenHash': hash(req.params.token) }).populate(populate);
  let entityType = 'GatePass';
  if (!pass) { pass = await VisitorPass.findOne({ 'qr.tokenHash': hash(req.params.token) }); entityType = 'VisitorPass'; }
  if (!pass) {
    pass = await StaffPass.findOne({ 'qr.tokenHash': hash(req.params.token) }).populate('staff', 'name employeeId photo active').populate('approvedBy', 'name');
    if (pass) entityType = 'StaffPass';
  }
  assert(pass, 404, 'Invalid QR code.'); await event(req, pass, 'QR_SCANNED', undefined, entityType);
  const valid = entityType === 'GatePass'
    ? pass.status === 'READY_FOR_EXIT' && pass.expiresAt > new Date() && pass.timing.requestedExit <= new Date() && !recurringExitIssue(pass)
    : entityType === 'VisitorPass'
      ? pass.status === 'REQUESTED' && pass.expectedExit > new Date()
      : ['APPROVED', 'EXITED'].includes(pass.status) && (!pass.expectedReturn || pass.expectedReturn > new Date());
  ok(res, { pass, entityType, valid });
}));
router.get('/manual/:number', requirePermission('gate.verify'), wrap(async (req, res) => {
  let pass = await GatePass.findOne({ gatePassNumber: req.params.number }).populate(populate); let entityType = 'GatePass';
  if (!pass) { pass = await VisitorPass.findOne({ passNumber: req.params.number }); entityType = 'VisitorPass'; }
  if (!pass) {
    pass = await StaffPass.findOne({ passNumber: req.params.number }).populate('staff', 'name employeeId photo active').populate('approvedBy', 'name');
    if (pass) entityType = 'StaffPass';
  }
  assert(pass, 404, 'Pass number not found.'); await event(req, pass, 'MANUAL_VERIFICATION', undefined, entityType);
  const valid = entityType === 'GatePass'
    ? pass.status === 'READY_FOR_EXIT' && pass.expiresAt > new Date() && pass.timing.requestedExit <= new Date() && !recurringExitIssue(pass)
    : entityType === 'VisitorPass'
      ? pass.status === 'REQUESTED' && pass.expectedExit > new Date()
      : ['APPROVED', 'EXITED'].includes(pass.status) && (!pass.expectedReturn || pass.expectedReturn > new Date());
  ok(res, { pass, entityType, valid });
}));
router.get('/:id', requirePermission('passes.view'), wrap(async (req, res) => ok(res, await findPass(req))));
const otpLimit = rateLimit({ windowMs: 15 * 60000, limit: 15, message: { success: false, message: 'Too many OTP requests. Try later.', data: {} } });
const normalizeMobile = value => {
  const cleaned = String(value ?? '').trim().replace(/[\s()-]/g, '');
  return /^[6-9]\d{9}$/.test(cleaned) ? `+91${cleaned}` : cleaned;
};
const updateParentMobileSchema = z.object({
  mobile: z.preprocess(normalizeMobile, phone),
  sendOtp: z.boolean().optional().default(true),
  channel: z.enum(['sms', 'email']).optional().default('sms'),
}).strict();
router.post('/:id/send-otp', requirePermission('passes.create'), otpLimit, validate(z.object({ channel: z.enum(['sms', 'email']).optional() }).strict()), wrap(async (req, res) => ok(res, await sendOTP(req, await findPass(req), req.body.channel), 'OTP delivery request processed.')));
router.post('/:id/verify-otp', requirePermission('passes.create'), otpLimit, validate(z.object({ otp: z.string().regex(/^\d{6}$/) }).strict()), wrap(async (req, res) => { await findPass(req); ok(res, await verifyOTP(req, req.params.id, req.body.otp), 'Parent verified.'); }));
router.post('/:id/update-parent-mobile', requirePermission('students.manage'), otpLimit, validate(updateParentMobileSchema), wrap(async (req, res) => {
  await findPass(req);
  const { changed } = await transaction(async session => {
    const pass = await GatePass.findOne({ _id: req.params.id, ...scoped(req) }).session(session);
    assert(pass, 404, 'Gate pass not found.');
    assert(pass.status === 'PARENT_VERIFICATION_PENDING', 409, 'Parent mobile can only be updated while the gate pass is awaiting parent verification.');
    assert(pass.expiresAt > new Date(), 409, 'Gate pass validity has expired.');
    const student = await Student.findById(pass.student).session(session);
    assert(student, 404, 'Student record not found.');
    const previousMobile = student.primaryMobile;
    const mobileChanged = previousMobile !== req.body.mobile;
    if (mobileChanged) {
      // Allow an immediate OTP on the newly registered number while invalidating any OTP/link sent to the lost one.
      await Student.updateOne(
        { _id: student._id },
        { $set: { primaryMobile: req.body.mobile }, $unset: { lastOtpAt: 1 } },
        { session },
      );
      await OTPVerification.deleteMany({ gatePass: pass._id }).session(session);
      pass.approvalLinkHash = undefined;
      pass.approvalLinkExpires = undefined;
      if (['Father', 'Mother', 'Guardian'].includes(pass.guardian?.type)) {
        pass.guardian.mobile = req.body.mobile;
      }
      await pass.save({ session });
      await event(req, pass, 'PARENT_CONTACT_UPDATED', session);
      await audit(req, 'STUDENT_PARENT_MOBILE_UPDATED', student._id, {
        gatePassId: pass._id,
        gatePassNumber: pass.gatePassNumber,
        previousMobile,
        newMobile: req.body.mobile,
      }, session);
    }
    return { changed: mobileChanged };
  });
  const refreshed = await findPass(req);
  if (!req.body.sendOtp) {
    return ok(res, { pass: refreshed, changed, otpSent: false }, changed ? 'Parent mobile updated.' : 'Registered mobile is unchanged.');
  }
  let delivery = null, otpSent = false, otpError = '';
  try {
    delivery = await sendOTP(req, refreshed, isConsoleOTPEnabled() ? undefined : req.body.channel);
    otpSent = true;
  } catch (err) {
    otpError = err.message || 'Unable to send OTP automatically.';
  }
  const message = otpSent
    ? (changed ? 'Parent mobile updated and fresh OTP sent.' : 'Fresh OTP sent to registered mobile.')
    : (changed ? `Parent mobile updated, but OTP could not be sent automatically: ${otpError}` : otpError);
  ok(res, { pass: refreshed, changed, otpSent, delivery, otpError }, message);
}));
router.post('/:id/approval-link', requirePermission('passes.create'), otpLimit, wrap(async (req, res) => {
  const pass = await findPass(req); const secret = token();
  const updated = await GatePass.findOneAndUpdate({ _id: pass._id, status: 'PARENT_VERIFICATION_PENDING', $or: [{ approvalLinkExpires: { $exists: false } }, { approvalLinkExpires: { $lt: new Date(Date.now() + 14 * 60000) } }] }, { $set: { approvalLinkHash: hash(secret), approvalLinkExpires: new Date(Date.now() + 15 * 60000) } }, { new: true });
  assert(updated, 409, 'Wait 60 seconds or check the pass status.');
  await event(req, pass, 'PARENT_APPROVAL_LINK_SENT');
  const delivery = await notifyPass(pass, 'GATE_PASS_REQUESTED', `Admission No: ${pass.student.admissionNumber}\nReason: ${pass.reason}\nRequested Exit: ${pass.timing.requestedExit.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}\nSecure approval link: ${env.frontend}/parent/approve/${secret}`);
  ok(res, delivery, 'Approval link delivery processed.');
}));
router.post('/:id/approve', requirePermission('passes.approve'), wrap(async (req, res) => {
  objectId.parse(req.params.id);
  const pass = await transaction(async session => {
    const pass = await GatePass.findOne({ _id: req.params.id, status: 'ADMIN_APPROVAL_PENDING' }).session(session);
    assert(pass, 409, 'Pass is not awaiting administrator approval.'); assert(pass.parentVerification.method !== 'DEVELOPMENT_OTP' || isConsoleOTPEnabled(), 409, 'This pass was verified using a development OTP and is valid only in development OTP mode.'); assert(pass.parentVerification.verified || (pass.parentVerification.method === 'MANUAL_OVERRIDE' && pass.parentVerification.skipReason?.trim() && pass.parentVerification.skippedBy) || (pass.isEmergency && pass.emergency.overrideBy), 409, 'Parent verification is required.');
    assert(pass.expiresAt > new Date(), 409, 'Pass validity has expired.');
    pass.approval = { status: 'APPROVED', approvedBy: req.user._id, approvedAt: new Date() }; pass.status = 'APPROVED'; await event(req, pass, 'ADMIN_APPROVED', session);
    assignQR(pass); pass.status = 'READY_FOR_EXIT'; await pass.save({ session }); await event(req, pass, 'READY_FOR_EXIT', session); return pass;
  }); const delivery = await notifyPass(pass, 'GATE_PASS_APPROVED', `Your digital gate pass: ${parentPassUrl(pass)}`); ok(res, { pass, delivery });
}));
for (const action of ['reject', 'cancel']) router.post(`/:id/${action}`, requirePermission(...(action === 'reject' ? ['passes.approve'] : ['passes.create', 'passes.approve'])), validate(z.object({ reason: text }).strict()), wrap(async (req, res) => {
  await findPass(req); assert(action !== 'reject' || can(req.user, 'passes.approve'), 403, 'Only administrators can reject requests.');
  const pass = await transaction(async session => {
    const pass = await GatePass.findOne({ _id: req.params.id, ...scoped(req), status: { $in: ['DRAFT', 'PARENT_VERIFICATION_PENDING', 'ADMIN_APPROVAL_PENDING', 'READY_FOR_EXIT'] } }).session(session);
    assert(pass, 409, 'This pass cannot be changed in its current state.'); pass.status = action === 'reject' ? 'REJECTED' : 'CANCELLED'; pass.approval.rejectionReason = req.body.reason; pass.approvalLinkHash = undefined; await pass.save({ session }); await event(req, pass, action === 'reject' ? 'PASS_REJECTED' : 'PASS_CANCELLED', session); return pass;
  }); await notifyPass(pass, `GATE_PASS_${pass.status}`); ok(res, pass);
}));
for (const action of ['exit', 'return']) router.post(`/:id/${action}`, requirePermission('gate.move'), validate(z.object({ gate: text.max(60) }).strict()), enforceGate, wrap(async (req, res) => {
  objectId.parse(req.params.id); const settings = await SystemSetting.findOne({ key: 'school' }); assert((settings?.gates || ['Main Gate']).includes(req.body.gate), 400, 'Select a configured school gate.');
  const pass = await transaction(async session => {
    const query = { _id: req.params.id, status: action === 'exit' ? 'READY_FOR_EXIT' : 'EXITED' };
    if (action === 'exit') { query.expiresAt = { $gt: new Date() }; query['timing.requestedExit'] = { $lte: new Date() }; } else query['timing.expectedReturn'] = { $ne: null };
    const pass = await GatePass.findOne(query).session(session); assert(pass, 409, 'Pass is not valid for this operation, is too early, expired, or was already used.');
    if (action === 'exit') { assert(!recurringExitIssue(pass), 409, recurringExitIssue(pass)); assert(pass.parentVerification.method !== 'DEVELOPMENT_OTP' || isConsoleOTPEnabled(), 409, 'Development-verified passes cannot authorize exit outside development OTP mode.'); assert(await Student.exists({ _id: pass.student, status: 'ACTIVE' }).session(session), 409, 'Student is no longer active. Contact administration.'); pass.timing.actualExit = new Date(); pass.timing.exitGate = req.body.gate; pass.status = pass.recurring?.enabled ? 'READY_FOR_EXIT' : pass.timing.expectedReturn ? 'EXITED' : 'NO_RETURN_REQUIRED'; if (pass.recurring?.enabled) { pass.recurring.lastExitDate = schoolDate(pass.timing.actualExit); pass.recurring.exits.push({ date: pass.recurring.lastExitDate, exitedAt: pass.timing.actualExit, gate: req.body.gate, performedBy: req.user._id }); if (pass.busNumber) { pass.busDriverNoticeStatus = 'PENDING'; pass.busDriverWhatsAppStatus = 'PENDING'; } } } else { pass.timing.actualReturn = new Date(); pass.status = 'RETURNED'; }
    await pass.save({ session }); await event(req, pass, action === 'exit' ? 'EXIT' : 'RETURN', session); return pass;
  });
  const parentNotice = await notifyPass(pass, action === 'exit' ? 'STUDENT_EXITED' : 'STUDENT_RETURNED');
  if (action === 'exit') {
    const busDriverNotice = pass.busNumber ? await sendBusDriverExitNotice(pass._id, req.body.gate) : undefined;
    return ok(res, { ...pass.toObject(), parentWhatsAppStatus: parentNotice?.parentWhatsAppStatus || pass.parentWhatsAppStatus, busDriverNoticeStatus: busDriverNotice?.status || pass.busDriverNoticeStatus, busDriverWhatsAppStatus: busDriverNotice?.whatsappStatus || pass.busDriverWhatsAppStatus, busDriverNotice });
  }
  ok(res, pass);
}));
router.post('/:id/retry-parent-notice', requirePermission('gate.move'), validate(z.object({ gate: text.max(60) }).strict()), enforceGate, wrap(async (req, res) => {
  objectId.parse(req.params.id);
  const settings = await SystemSetting.findOne({ key: 'school' });
  assert((settings?.gates || ['Main Gate']).includes(req.body.gate), 400, 'Select a configured school gate.');
  const pass = await GatePass.findById(req.params.id);
  assert(pass, 404, 'Gate pass not found.');
  assert(['EXITED', 'NO_RETURN_REQUIRED'].includes(pass.status) || (pass.recurring?.enabled && pass.recurring.lastExitDate === schoolDate(new Date())), 409, 'A parent exit notification is available only after a recorded exit.');
  if (pass.parentWhatsAppStatus === 'SENT') return ok(res, pass);
  const parentNotice = await notifyPass(pass, 'STUDENT_EXITED');
  return ok(res, { ...pass.toObject(), parentWhatsAppStatus: parentNotice?.parentWhatsAppStatus || pass.parentWhatsAppStatus });
}));
router.post('/:id/retry-driver-notice', requirePermission('gate.move'), validate(z.object({ gate: text.max(60) }).strict()), enforceGate, wrap(async (req, res) => {
  objectId.parse(req.params.id);
  const settings = await SystemSetting.findOne({ key: 'school' });
  assert((settings?.gates || ['Main Gate']).includes(req.body.gate), 400, 'Select a configured school gate.');
  const pass = await GatePass.findById(req.params.id);
  assert(pass, 404, 'Gate pass not found.');
  assert(pass.busNumber && (['EXITED', 'NO_RETURN_REQUIRED'].includes(pass.status) || (pass.recurring?.enabled && pass.recurring.lastExitDate === schoolDate(new Date()))), 409, 'A driver notification is available only for a bus-assigned pass after a recorded exit.');
  const busDriverNotice = await sendBusDriverExitNotice(pass._id, req.body.gate, true);
  return ok(res, { ...pass.toObject(), busDriverNoticeStatus: busDriverNotice.status, busDriverWhatsAppStatus: busDriverNotice.whatsappStatus, busDriverNotice });
}));
router.get('/:id/qr', requirePermission('passes.view'), wrap(async (req, res) => { const pass = await findPass(req); assert(pass.qr?.generatedAt, 409, 'Pass has not been approved.'); ok(res, { image: await qrImage(pass), url: qrUrl(pass) }); }));
router.get('/:id/pdf', requirePermission('passes.view'), wrap(async (req, res) => { const pass = await findPass(req); assert(pass.qr?.generatedAt, 409, 'Pass has not been approved.'); await passPDF(pass, res, await SystemSetting.findOne({ key: 'school' })); }));
router.post('/:id/share', requirePermission('passes.create'), wrap(async (req, res) => { const pass = await findPass(req); assert(pass.status === 'READY_FOR_EXIT' && pass.expiresAt > new Date(), 409, 'Only a valid approved pass can be shared.'); ok(res, await notifyPass(pass, 'GATE_PASS_APPROVED', `Your digital gate pass: ${parentPassUrl(pass)}`)); }));
export default router;
