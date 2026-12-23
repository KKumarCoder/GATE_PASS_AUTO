import {sendStaffOTP,validateStaffOTP} from '../services/staff-otp.service.js';
import {rateLimit} from 'express-rate-limit';
import { permissionsFor, assignedGateFor, isAdmin } from '../../shared/access.mjs';
import { Router } from 'express';
import {schoolDate} from '../../shared/recurring.mjs';
import { env, isEmailOTPConfigured, isSmsOTPConfigured } from '../config/env.js';
import bcrypt from 'bcrypt';
import multer from 'multer';
import sharp from 'sharp';
import { isCloudinaryReady, uploadToCloudinary } from '../services/cloudinary.js';
import yauzl from 'yauzl';
import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Student, BusDriver, GatePass, User, Session, SystemSetting, GateEvent, AuditLog, Notification, VisitorPass, StaffPass, StaffMember, StaffOTP } from '../models/index.js';
import { authenticate, permit, admins, requirePermission, enforceGate, can } from '../middleware/auth.js';
import { validate, studentSchema, visitorSchema, staffSchema, busStaffSchema, userSchema, accessSchema, settingsSchema, objectId, text, pageNumber } from '../validators/index.js';
import { wrap, ok, assert, audit, transaction, escapeRegex, number, event } from '../utils/core.js';
import { assignQR, qrImage } from '../services/qr/qr.service.js';
import { guardPinLookup } from '../utils/guard-pin.js';
const router=Router();router.use(authenticate);
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1}});
const bulkPhotoUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:15}});
async function validateWorkbookArchive(buffer){await new Promise((resolve,reject)=>yauzl.fromBuffer(buffer,{lazyEntries:true},(err,zip)=>{if(err)return reject(err);let total=0,count=0;zip.on('error',reject);zip.on('entry',entry=>{total+=entry.uncompressedSize;count++;if(total>25*1024*1024||count>1000){zip.close();return reject(new Error('Workbook archive is too large.'));}zip.readEntry();});zip.on('end',resolve);zip.readEntry();}));}
export const uploadDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../uploads');
async function processAndStorePhoto(b){
  let ext;
  if(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)ext='jpg';
  else if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))ext='png';
  else if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')ext='webp';
  assert(ext,400,'Only JPEG, PNG and WebP images are allowed.');
  let cleaned;
  try{cleaned=await sharp(b,{limitInputPixels:16000000}).rotate().resize(1000,1000,{fit:'inside',withoutEnlargement:true}).jpeg({quality:85}).toBuffer();}
  catch{assert(false,400,'Image cannot be decoded or exceeds the pixel limit.');}
  if(isCloudinaryReady()){
    try{
      const cRes=await uploadToCloudinary(cleaned,{folder:'srps-gatepass/photos'});
      return {url:cRes.secure_url,storage:'cloudinary'};
    }catch(err){
      console.warn('Cloudinary upload stream failed, using local storage fallback:',err?.message||err);
    }
  }
  await fs.mkdir(uploadDir,{recursive:true});
  const filename=`${crypto.randomUUID()}.jpg`;
  await fs.writeFile(path.join(uploadDir,filename),cleaned,{flag:'wx'});
  return {url:`/api/uploads/${filename}`,storage:'local'};
}
router.post('/uploads',requirePermission('students.manage','visitors.create','settings.manage','bus-staff.view'),upload.single('file'),wrap(async(req,res)=>{
  assert(req.file,400,'Select an image.');
  const stored=await processAndStorePhoto(req.file.buffer);
  await audit(req,'PHOTO_UPLOADED');
  ok(res,{url:stored.url},'Image uploaded.',201);
}));
router.get('/uploads/:file',wrap(async(req,res)=>{assert(/^[a-f0-9-]+\.(jpg|png|webp)$/.test(req.params.file),400,'Invalid file.');res.set('Cache-Control','private, max-age=300');res.sendFile(path.join(uploadDir,req.params.file));}));
function studentTokenClause(re) {
  return [
    { admissionNumber: re },
    { name: re },
    { primaryMobile: re },
    { alternativeMobile: re },
    { fatherName: re },
    { motherName: re },
    { rollNumber: re },
    { villageName: re },
    { email: re },
    { className: re },
    { section: re },
  ];
}

function scoreStudentMatch(student, rawQ, tokens) {
  const qLower = rawQ.toLowerCase();
  const qDigits = rawQ.replace(/\D/g, '');
  const adm = String(student.admissionNumber || '').trim().toLowerCase();
  const name = String(student.name || '').trim().toLowerCase();
  const roll = String(student.rollNumber || '').trim().toLowerCase();
  const father = String(student.fatherName || '').trim().toLowerCase();
  const mother = String(student.motherName || '').trim().toLowerCase();
  const village = String(student.villageName || '').trim().toLowerCase();
  const email = String(student.email || '').trim().toLowerCase();
  const mobFull = String(student.primaryMobile || '').replace(/\D/g, '');
  const mobLocal = mobFull.replace(/^91(?=\d{10}$)/, '');
  const altFull = String(student.alternativeMobile || '').replace(/\D/g, '');
  const altLocal = altFull.replace(/^91(?=\d{10}$)/, '');

  if (adm === qLower) return 10000;
  if (adm.startsWith(qLower)) return 8000 - Math.min(adm.length, 50);
  if (name === qLower) return 7000;
  if (roll && roll === qLower) return 7000;
  if (qDigits.length >= 6 && (mobLocal === qDigits || mobFull === qDigits || altLocal === qDigits || altFull === qDigits)) return 7000;
  if (name.startsWith(qLower)) return 6000;
  const words = name.split(/\s+/);
  if (words.some(w => w.startsWith(qLower))) return 5000;
  if (tokens.length > 1 && tokens.every(t => { const tl = t.toLowerCase(); return name.includes(tl) || adm.includes(tl); })) return 4500;
  if (adm.includes(qLower)) return 4000;
  if (name.includes(qLower)) return 3000;
  if (qDigits.length >= 3 && (mobLocal.startsWith(qDigits) || mobLocal.endsWith(qDigits) || altLocal.startsWith(qDigits) || altLocal.endsWith(qDigits))) return 2500;
  if (roll.startsWith(qLower)) return 2500;
  if (father.startsWith(qLower) || mother.startsWith(qLower)) return 2000;
  if (father.includes(qLower) || mother.includes(qLower) || roll.includes(qLower) || village.startsWith(qLower)) return 1500;
  if (village.includes(qLower) || email.startsWith(qLower)) return 1000;
  return 500;
}

router.get('/students',requirePermission('students.view'),wrap(async(req,res)=>{
  const query={};
  if(req.query.className)query.className=String(req.query.className);
  if(req.query.section)query.section=String(req.query.section);
  if(req.query.status)query.status=String(req.query.status);
  const page=pageNumber.parse(req.query.page);
  const limit=z.coerce.number().int().min(5).max(50).default(30).parse(req.query.limit);
  const rawQ=String(req.query.q||'').trim().slice(0,100);
  if(!rawQ){
    const [items,total]=await Promise.all([
      Student.find(query).select('-lastOtpAt -__v').sort({name:1}).skip((page-1)*limit).limit(limit).lean(),
      Student.countDocuments(query)
    ]);
    return ok(res,{items,total,page});
  }
  const tokens=rawQ.split(/\s+/).filter(Boolean);
  if(tokens.length<=1){
    const re={$regex:escapeRegex(rawQ),$options:'i'};
    query.$or=studentTokenClause(re);
  }else{
    query.$and=tokens.map(token=>({$or:studentTokenClause({$regex:escapeRegex(token),$options:'i'})}));
  }
  const matches=await Student.find(query).select('-lastOtpAt -__v').lean();
  const ranked=matches
    .map(student=>({student,score:scoreStudentMatch(student,rawQ,tokens)}))
    .sort((a,b)=>b.score-a.score||String(a.student.name||'').localeCompare(String(b.student.name||'')))
    .map(entry=>entry.student);
  const items=ranked.slice((page-1)*limit,page*limit);
  ok(res,{items,total:ranked.length,page});
}));
router.get('/students/:id',requirePermission('students.view'),wrap(async(req,res)=>{objectId.parse(req.params.id);const record=await Student.findById(req.params.id);assert(record,404,'Student not found.');ok(res,record);}));
router.get('/bus-drivers',requirePermission('passes.create'),wrap(async(req,res)=>ok(res,{items:await BusDriver.find().select('busNumber driverName email mobile phone whatsappEnabled whatsappNumber').sort({busNumber:1}).lean().then(items=>items.map(({busNumber,driverName,email,mobile,phone,whatsappEnabled,whatsappNumber})=>({busNumber,driverName,emailConfigured:Boolean(email),whatsappConfigured:Boolean(whatsappEnabled!==false&&(whatsappNumber||mobile||phone))})))})));
router.get('/bus-staff',requirePermission('settings.manage','bus-staff.view'),wrap(async(req,res)=>ok(res,{items:await BusDriver.find().sort({busNumber:1}).lean().then(items=>items.map(({_id,staffId,busNumber,driverName,mobile,phone,whatsappEnabled,whatsappNumber,email,photo})=>({_id,staffId:staffId||'',busNumber,driverName,mobile:mobile||phone||'',whatsappEnabled:whatsappEnabled!==false,whatsappNumber:whatsappNumber||'',email,photo:photo||''})))})));
router.post('/bus-staff',requirePermission('settings.manage','bus-staff.view'),validate(busStaffSchema),wrap(async(req,res)=>{
  const {staffId,busNumber}=req.body;
  assert(!await BusDriver.exists({$or:[{staffId},{busNumber}]}),409,'A staff ID or bus number is already registered.');
  const staff=await transaction(async session=>{
    const [record]=await BusDriver.create([{...req.body,phone:req.body.mobile}],{session});
    await audit(req,'BUS_STAFF_CREATED',record._id,{staffId,busNumber},session);
    const rawMobile=record.mobile||record.phone||'';
    const formattedMobile=rawMobile?(rawMobile.startsWith('+')?rawMobile:`+91${rawMobile}`):'';
    const existingStaff=await StaffMember.findOne({employeeId:staffId}).session(session);
    if(existingStaff){
      Object.assign(existingStaff,{name:record.driverName,staffRole:existingStaff.staffRole||'bus staff',designation:existingStaff.designation||`Bus ${record.busNumber} Driver`,mobile:formattedMobile||existingStaff.mobile,email:record.email?record.email.toLowerCase():existingStaff.email,photo:record.photo||existingStaff.photo,active:true,deletedAt:null});
      await existingStaff.save({session});
    } else {
      await StaffMember.create([{employeeId:staffId,name:record.driverName,staffRole:'bus staff',designation:`Bus ${record.busNumber} Driver`,mobile:formattedMobile,email:record.email?record.email.toLowerCase():'',photo:record.photo||'',active:true,source:'Bus Staff Directory'}],{session});
    }
    return record;
  });
  ok(res,{...staff.toObject(),mobile:staff.mobile||staff.phone,whatsappEnabled:staff.whatsappEnabled!==false,whatsappNumber:staff.whatsappNumber||''},'Bus staff added.',201);
}));
router.put('/bus-staff/:id',requirePermission('settings.manage','bus-staff.view'),validate(busStaffSchema),wrap(async(req,res)=>{
  objectId.parse(req.params.id);
  const staff=await transaction(async session=>{
    const record=await BusDriver.findById(req.params.id).session(session);assert(record,404,'Bus staff not found.');
    const prevStaffId=record.staffId;
    assert(!await BusDriver.exists({_id:{$ne:record._id},$or:[{staffId:req.body.staffId},{busNumber:req.body.busNumber}]}).session(session),409,'A staff ID or bus number is already registered.');
    if(record.busNumber!==req.body.busNumber)assert(!await GatePass.exists({busNumber:record.busNumber,status:{$in:['PARENT_VERIFICATION_PENDING','PARENT_VERIFIED','ADMIN_APPROVAL_PENDING','APPROVED','READY_FOR_EXIT','EXITED']}}).session(session),409,'This bus has active gate passes. Complete them before changing its bus number.');
    record.set({...req.body,phone:req.body.mobile});await record.save({session});await audit(req,'BUS_STAFF_UPDATED',record._id,{staffId:record.staffId,busNumber:record.busNumber},session);
    const rawMobile=record.mobile||record.phone||'';
    const formattedMobile=rawMobile?(rawMobile.startsWith('+')?rawMobile:`+91${rawMobile}`):'';
    const existingStaff=await StaffMember.findOne({employeeId:prevStaffId}).session(session);
    if(existingStaff){
      existingStaff.employeeId=record.staffId;
      existingStaff.name=record.driverName;
      existingStaff.designation=`Bus ${record.busNumber} Driver`;
      if(formattedMobile)existingStaff.mobile=formattedMobile;
      if(record.email)existingStaff.email=record.email.toLowerCase();
      if(record.photo)existingStaff.photo=record.photo;
      await existingStaff.save({session});
    }
    return record;
  });
  ok(res,{...staff.toObject(),mobile:staff.mobile||staff.phone,whatsappEnabled:staff.whatsappEnabled!==false,whatsappNumber:staff.whatsappNumber||''},'Bus staff updated.');
}));
router.delete('/bus-staff/:id',requirePermission('settings.manage','bus-staff.view'),wrap(async(req,res)=>{
  objectId.parse(req.params.id);
  await transaction(async session=>{
    const record=await BusDriver.findById(req.params.id).session(session);assert(record,404,'Bus staff not found.');
    assert(!await GatePass.exists({busNumber:record.busNumber,status:{$in:['PARENT_VERIFICATION_PENDING','PARENT_VERIFIED','ADMIN_APPROVAL_PENDING','APPROVED','READY_FOR_EXIT','EXITED']}}).session(session),409,'This bus has active gate passes. Complete them before removing its bus staff.');
    await record.deleteOne({session});await audit(req,'BUS_STAFF_REMOVED',record._id,{staffId:record.staffId,busNumber:record.busNumber},session);
  });
  ok(res,{},'Bus staff removed.');
}));
router.post('/students',requirePermission('students.manage'),validate(studentSchema),wrap(async(req,res)=>{
  const record=await transaction(async session=>{const [s]=await Student.create([req.body],{session});await audit(req,'STUDENT_CREATED',s._id,{},session);return s;});ok(res,record,'Student added.',201);
}));
router.patch('/students/:id/status',requirePermission('students.manage'),validate(z.object({status:z.enum(['ACTIVE','INACTIVE'])}).strict()),wrap(async(req,res)=>{
 objectId.parse(req.params.id);
 const record=await transaction(async session=>{const student=await Student.findById(req.params.id).session(session);assert(student,404,'Student not found.');student.status=req.body.status;await student.save({session});await audit(req,'STUDENT_STATUS_CHANGED',student._id,{status:student.status},session);return student;});ok(res,record);
}));
router.put('/students/:id',requirePermission('students.manage'),validate(studentSchema),wrap(async(req,res)=>{
  objectId.parse(req.params.id);const record=await transaction(async session=>{const old=await Student.findById(req.params.id).session(session);assert(old,404,'Student not found.');const mobileChanged=old.primaryMobile!==req.body.primaryMobile,emailChanged=old.email!==req.body.email;if(mobileChanged||emailChanged)assert(!await GatePass.exists({student:old._id,status:{$in:['PARENT_VERIFICATION_PENDING','ADMIN_APPROVAL_PENDING','READY_FOR_EXIT','EXITED']}}).session(session),409,'Cancel or complete active gate passes before changing the registered contact, or update the parent mobile directly from the pending gate pass OTP verification screen.');old.set(req.body);await old.save({session});await audit(req,'STUDENT_UPDATED',old._id,{registeredMobileChanged:mobileChanged,registeredEmailChanged:emailChanged},session);return old;});ok(res,record);
}));
router.delete('/students/:id',requirePermission('students.manage'),wrap(async(req,res)=>{
  objectId.parse(req.params.id);
  await transaction(async session=>{
    const student=await Student.findById(req.params.id).session(session);
    assert(student,404,'Student not found.');
    assert(!await GatePass.exists({student:student._id,status:{$in:['DRAFT','PARENT_VERIFICATION_PENDING','PARENT_VERIFIED','ADMIN_APPROVAL_PENDING','APPROVED','READY_FOR_EXIT','EXITED']}}).session(session),409,'Cancel or complete this student’s active gate passes before deleting the student.');
    await student.deleteOne({session});
    await audit(req,'STUDENT_DELETED',student._id,{},session);
  });
  ok(res,{},'Student deleted permanently; gate-pass and audit history retained.');
}));
function normalizeStudentImportRow(row) {
  const isERPFormat = !row.admissionNumber && Boolean(row['Adm No'] || row['Admission No'] || row['First Name']);
  if (!isERPFormat && row.admissionNumber) return row;
  const adm = String(row.admissionNumber || row['Adm No'] || row['Admission No'] || row['Admission Number'] || '').trim();
  const rawName = row.name || [row['First Name'], row['Last Name']].filter(Boolean).join(' ').trim();
  const name = String(rawName).trim();
  const rawClass = row.className || row['Class'] || '';
  let className = String(rawClass).replace(/\s*(st|nd|rd|th)$/i, '').trim();
  if (/^balvatika[_\s-]*(\d+)$/i.test(className)) {
    className = className.replace(/^balvatika[_\s-]*(\d+)$/i, 'BALVATIKA $1');
  }
  const section = String(row.section || row['Section'] || '').trim().toUpperCase();
  const village = String(row.villageName || row['Address'] || 'Not recorded').trim();
  const rawMobile = String(row.primaryMobile || row['Mobile'] || '').replace(/\D/g, '');
  const primaryMobile = rawMobile.length === 10 ? `+91${rawMobile}` : (rawMobile.startsWith('91') && rawMobile.length === 12) ? `+${rawMobile}` : (row.primaryMobile || row['Mobile'] || '');
  const cleanNameForEmail = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const email = (row.email && String(row.email).trim())
    ? String(row.email).trim().toLowerCase()
    : (row['Email'] && String(row['Email']).trim())
      ? String(row['Email']).trim().toLowerCase()
      : (cleanNameForEmail && adm ? `${cleanNameForEmail}.${adm}@srpskanhra.com` : '');
  let dateOfBirth = '';
  const rawDob = row.dateOfBirth || row['DOB'];
  if (rawDob) {
    const d = new Date(rawDob);
    if (!isNaN(d.getTime())) dateOfBirth = d.toISOString();
  }
  return {
    admissionNumber: adm,
    name,
    className,
    section,
    villageName: village || 'Not recorded',
    rollNumber: String(row.rollNumber || row['Roll No'] || row['Roll Number'] || adm).trim(),
    gender: (row.gender || row['Gender'] || ''),
    dateOfBirth: dateOfBirth || '',
    photo: row.photo || '',
    fatherName: String(row.fatherName || row['Father Name'] || '').trim(),
    motherName: String(row.motherName || row['Mother Name'] || '').trim(),
    guardianName: String(row.guardianName || '').trim(),
    primaryMobile,
    email,
    alternativeMobile: row.alternativeMobile || '',
    address: String(row.address || row['Address'] || '').trim(),
    transportType: row.transportType || (row['Route List'] ? 'BUS' : ''),
    busRoute: String(row.busRoute || row['Route List'] || '').trim(),
    status: row.status || 'ACTIVE'
  };
}
router.post('/students/import',requirePermission('students.manage'),upload.single('file'),wrap(async(req,res)=>{
  assert(req.file,400,'Select a CSV or Excel file.');let rows;
  if(req.file.originalname.toLowerCase().endsWith('.xlsx')){try{await validateWorkbookArchive(req.file.buffer);}catch{assert(false,400,'Invalid Excel archive or expanded size exceeds 25 MB.');}const workbook=new ExcelJS.Workbook();try{await workbook.xlsx.load(req.file.buffer);}catch{assert(false,400,'Invalid Excel workbook.');}const sheet=workbook.worksheets[0];assert(sheet,400,'Workbook is empty.');assert(sheet.rowCount<=1001,400,'Import at most 1,000 rows.');const headers=sheet.getRow(1).values.slice(1).map(String);rows=[];sheet.eachRow((row,index)=>{if(index>1)rows.push(Object.fromEntries(headers.map((h,i)=>[h,String(row.getCell(i+1).text||'')])));});}
  else {assert(req.file.originalname.toLowerCase().endsWith('.csv'),400,'Select a CSV or Excel file.');try{rows=parse(req.file.buffer,{columns:true,skip_empty_lines:true,bom:true,trim:true,max_record_size:10000});}catch{assert(false,400,'Invalid CSV file. Check column counts and quoting.');}}
  assert(rows.length>0&&rows.length<=1000,400,'Import between 1 and 1,000 students.');const parsed=rows.map((row,i)=>{const normalized=normalizeStudentImportRow(row);const value=studentSchema.safeParse(normalized);assert(value.success,400,`Invalid row ${i+2}: ${value.error?.issues.map(x=>`${x.path.join('.')}: ${x.message}`).join('; ')}`);return value.data;});
  await transaction(async session=>{await Student.insertMany(parsed,{session});await audit(req,'STUDENTS_IMPORTED',undefined,{count:parsed.length},session);});ok(res,{count:parsed.length},'Students imported.',201);
}));
router.post('/students/match-admission-numbers',requirePermission('students.manage'),validate(z.object({admissionNumbers:z.array(z.string().trim().min(1).max(60)).min(1).max(5000)}).strict()),wrap(async(req,res)=>{
  const students=await Student.find({}).select('_id admissionNumber name className section photo').lean();
  const exactMap=new Map(),lowerMap=new Map();
  for(const s of students){
    const key=String(s.admissionNumber||'').trim();
    if(!key)continue;
    exactMap.set(key,s);
    if(!lowerMap.has(key.toLowerCase()))lowerMap.set(key.toLowerCase(),s);
  }
  const matched=[],unmatched=[];
  for(const raw of req.body.admissionNumbers){
    const stem=String(raw||'').trim();
    const hit=exactMap.get(stem)||lowerMap.get(stem.toLowerCase());
    if(hit)matched.push({stem,_id:hit._id,admissionNumber:hit.admissionNumber,name:hit.name,className:hit.className,section:hit.section,hasPhoto:Boolean(hit.photo)});
    else unmatched.push(stem);
  }
  ok(res,{matched,unmatched});
}));
router.post('/students/bulk-photos',requirePermission('students.manage'),bulkPhotoUpload.array('files',15),wrap(async(req,res)=>{
  assert(Array.isArray(req.files)&&req.files.length>0,400,'Select at least one image file to upload.');
  let stems=[];
  if(req.body?.admissions){
    try{const parsed=JSON.parse(req.body.admissions);if(Array.isArray(parsed))stems=parsed.map(v=>String(v||'').trim());}
    catch{assert(false,400,'Invalid admissions metadata.');}
  }
  const overwrite=req.body?.overwrite!=='false';
  const students=await Student.find({}).select('_id admissionNumber name photo').lean();
  const exactMap=new Map(),lowerMap=new Map();
  for(const s of students){
    const key=String(s.admissionNumber||'').trim();
    if(!key)continue;
    exactMap.set(key,s);
    if(!lowerMap.has(key.toLowerCase()))lowerMap.set(key.toLowerCase(),s);
  }
  const updated=[],skipped=[],failed=[];
  const items=req.files.map((file,index)=>({
    file,
    stem:(stems[index]||path.parse(String(file.originalname||'')).name).trim(),
  }));
  let cursor=0;
  async function worker(){
    while(cursor<items.length){
      const current=items[cursor++];
      const student=exactMap.get(current.stem)||lowerMap.get(current.stem.toLowerCase());
      if(!student){skipped.push({stem:current.stem,reason:'No student found with this admission number.'});continue;}
      if(!overwrite&&student.photo){skipped.push({stem:current.stem,admissionNumber:student.admissionNumber,reason:'Student already has a photo.'});continue;}
      try{
        const stored=await processAndStorePhoto(current.file.buffer);
        await Student.updateOne({_id:student._id},{$set:{photo:stored.url}});
        updated.push({stem:current.stem,admissionNumber:student.admissionNumber,name:student.name,url:stored.url,storage:stored.storage});
      }catch(err){
        failed.push({stem:current.stem,admissionNumber:student.admissionNumber,error:err?.message||'Failed to process image.'});
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(4,items.length)},()=>worker()));
  if(updated.length>0){
    await audit(req,'STUDENT_PHOTOS_BULK_UPDATED',undefined,{updated:updated.length,skipped:skipped.length,failed:failed.length});
  }
  ok(res,{updated,skipped,failed},`Updated ${updated.length} student photo(s).`);
}));
router.get('/users',requirePermission('users.manage','staff.manage'),wrap(async(req,res)=>{
  const today=schoolDate();
  const passesToday=await StaffPass.find({$or:[{passDate:today},{passDate:{$exists:false},$expr:{$eq:[{$dateToString:{format:'%Y-%m-%d',date:'$createdAt',timezone:'Asia/Kolkata'}},today]}}]}).select('staff employeeId');
  const passEmpIds=new Set(passesToday.map(p=>p.employeeId).filter(Boolean));
  const passStaffIds=new Set(passesToday.map(p=>String(p.staff)));
  const users=await User.find().select('name email mobile employeeId role department active permissions assignedGate scannerOnly').sort({name:1}).limit(500);
  const items=users.map(u=>{const obj=u.toObject();obj.hasPassToday=passEmpIds.has(u.employeeId)||passStaffIds.has(String(u._id));return obj;});
  ok(res,{items});
}));
router.post('/users',permit(...admins),validate(userSchema),wrap(async(req,res)=>{
  assert(req.user.role==='SUPER_ADMIN'||!['SUPER_ADMIN','ADMIN'].includes(req.body.role),403,'Only a super administrator can appoint administrators.');const {password,...data}=req.body;await validateGate(data);if(isAdmin(data))data.permissions=undefined;const passwordHash=await bcrypt.hash(password,12);
  const user=await transaction(async session=>{const [u]=await User.create([{...data,passwordHash}],{session});await audit(req,'USER_CREATED',u._id,{role:u.role,permissions:permissionsFor(u),assignedGate:assignedGateFor(u)},session);return u;});ok(res,{_id:user._id,name:user.name,role:user.role},'Staff account created.',201);
}));
async function validateGate(data) {
  const gate=assignedGateFor(data);
  if(gate){const settings=await SystemSetting.findOne({key:'school'});assert((settings?.gates||['Main Gate']).includes(gate),400,'Choose a configured gate.');data.assignedGate=gate;}
}
router.patch('/users/:id',permit(...admins),validate(accessSchema),wrap(async(req,res)=>{
  objectId.parse(req.params.id);assert(req.params.id!==String(req.user._id),400,'You cannot change your own access.');
  await transaction(async session=>{
    const user=await User.findById(req.params.id).session(session);assert(user,404,'User not found.');
    assert(user.role!=='SUPER_ADMIN'&&(req.user.role==='SUPER_ADMIN'||user.role!=='ADMIN'),403,'This administrator account is protected.');
    assert(req.body.role!=='SUPER_ADMIN'&&(req.user.role==='SUPER_ADMIN'||req.body.role!=='ADMIN'),403,'Only a super administrator can appoint administrators.');
    const before={role:user.role,permissions:permissionsFor(user),assignedGate:assignedGateFor(user),active:user.active,mobile:user.mobile};
    if(req.body.role && req.body.role!==user.role){user.permissions=undefined;user.assignedGate=undefined;user.guardPinHash=undefined;user.guardPinLookup=undefined;user.scannerOnly=false;}
    user.set(req.body);if(isAdmin(user)&&!req.body.permissions)user.permissions=undefined;
    await validateGate(user);user.sessionVersion+=1;
    await user.save({session});await Session.deleteMany({user:user._id}).session(session);
    await audit(req,'USER_ACCESS_CHANGED',user._id,{before,after:{role:user.role,permissions:permissionsFor(user),assignedGate:assignedGateFor(user),active:user.active,mobile:user.mobile}},session);
  });ok(res,{},'Access updated. The staff member must sign in again.');
}));
router.patch('/users/:id/pin',permit(...admins),validate(z.object({pin:z.string().regex(/^\d{6}$/)}).strict()),wrap(async(req,res)=>{
  objectId.parse(req.params.id);
  const pinHash=await bcrypt.hash(req.body.pin,12),lookup=guardPinLookup(req.body.pin);
  try {
    await transaction(async session=>{
      const user=await User.findById(req.params.id).session(session);
      assert(user,404,'User not found.');
      assert(user.role==='SECURITY_GUARD',400,'PIN login is only available for security guards.');
      assert(!await User.exists({_id:{$ne:user._id},guardPinLookup:lookup}).session(session),409,'This PIN is already in use. Choose another PIN.');
      user.guardPinHash=pinHash;user.guardPinLookup=lookup;user.scannerOnly=true;user.sessionVersion+=1;
      await user.save({session});await Session.deleteMany({user:user._id}).session(session);
      await audit(req,'GUARD_PIN_SET',user._id,{},session);
    });
  } catch(e) { if(e.code===11000) assert(false,409,'This PIN is already in use. Choose another PIN.'); throw e; }
  ok(res,{},'PIN saved. This guard can access only the Gate Scanner.');
}));
router.patch('/users/:id/password',permit(...admins),validate(z.object({password:z.string().min(12).max(128)}).strict()),wrap(async(req,res)=>{
  objectId.parse(req.params.id);assert(req.params.id!==String(req.user._id),400,'You cannot change your own password here.');
  const passwordHash=await bcrypt.hash(req.body.password,12);
  await transaction(async session=>{
    const user=await User.findById(req.params.id).session(session);assert(user,404,'User not found.');
    assert(user.role!=='SUPER_ADMIN'&&(req.user.role==='SUPER_ADMIN'||user.role!=='ADMIN'),403,'This administrator account is protected.');
    user.passwordHash=passwordHash;user.resetHash=undefined;user.resetExpires=undefined;user.sessionVersion+=1;
    await user.save({session});await Session.deleteMany({user:user._id}).session(session);
    await audit(req,'STAFF_PASSWORD_SET',user._id,{role:user.role},session);
  });
  ok(res,{},'Password updated. The staff member must sign in again.');
}));
router.delete('/users/:id',permit(...admins),wrap(async(req,res)=>{
  objectId.parse(req.params.id);assert(req.params.id!==String(req.user._id),400,'You cannot delete your own account.');
  await transaction(async session=>{
    const user=await User.findById(req.params.id).session(session);assert(user,404,'User not found.');
    assert(user.role!=='SUPER_ADMIN',403,'The super administrator account cannot be deleted.');
    assert(req.user.role==='SUPER_ADMIN'||user.role!=='ADMIN',403,'Only a super administrator can delete administrators.');
    assert(!await StaffPass.exists({staff:user._id,status:{$in:['REQUESTED','APPROVED','EXITED']}}).session(session),409,'Complete or cancel active staff movements before deleting this user.');
    await Session.deleteMany({user:user._id}).session(session);
    await user.deleteOne({session});
    await audit(req,'USER_DELETED',user._id,{employeeId:user.employeeId,name:user.name,role:user.role},session);
  });
  ok(res,{},'Staff account permanently deleted.');
}));
router.get('/settings',wrap(async(req,res)=>{const settings=await SystemSetting.findOne({key:'school'}).lean();const otpChannels={sms:isSmsOTPConfigured(),email:isEmailOTPConfigured()};const apitxtWhatsAppConfigured=Boolean((process.env.APITXT_WHATSAPP_AUTH_KEY||process.env.APITXT_AUTH_KEY)?.trim()&&process.env.APITXT_WHATSAPP_PROJECT_REF_ID?.trim());if(!can(req.user,'settings.manage'))return ok(res,{schoolName:settings?.schoolName,address:settings?.address,logo:settings?.logo,gates:assignedGateFor(req.user)?[assignedGateFor(req.user)]:(settings?.gates||['Main Gate']),otpDeliveryMode:env.otpDeliveryMode,otpChannels});ok(res,{...settings,whatsappProvider:process.env.WHATSAPP_PROVIDER||'none',whatsappConfigured:Boolean(process.env.WHATSAPP_TOKEN),apitxtWhatsAppConfigured,otpDeliveryMode:env.otpDeliveryMode,otpChannels});}));
router.put('/settings',requirePermission('settings.manage'),validate(settingsSchema),wrap(async(req,res)=>{const settings=await transaction(async session=>{const assigned=await User.find({active:true}).select('role assignedGate').session(session);assert(assigned.every(user=>!assignedGateFor(user)||req.body.gates.includes(assignedGateFor(user))),409,'Reassign staff before removing their assigned gate.');const s=await SystemSetting.findOneAndUpdate({key:'school'},req.body,{upsert:true,new:true,session});await audit(req,'SETTINGS_UPDATED',s._id,{},session);return s;});ok(res,settings);}));
for(const [route,Model,sort] of [['gate-logs',GateEvent,'timestamp'],['audit-logs',AuditLog,'createdAt'],['notifications',Notification,'createdAt']])router.get(`/${route}`,requirePermission(route==='gate-logs'?'logs.view':route==='audit-logs'?'audit.view':'notifications.view'),wrap(async(req,res)=>{const page=pageNumber.parse(req.query.page);const query={};if(req.query.gatePassId){objectId.parse(req.query.gatePassId);query.gatePassId=req.query.gatePassId;}const items=await Model.find(query).sort({[sort]:-1}).skip((page-1)*50).limit(50).populate(route==='notifications'?[]:[{path:'performedBy',select:'name role'}]);ok(res,{items,total:await Model.countDocuments(query),page});}));
router.get('/visitors',requirePermission('visitors.view'),wrap(async(req,res)=>{const query={};if(req.query.q){const re={$regex:escapeRegex(String(req.query.q).slice(0,100)),$options:'i'};query.$or=[{name:re},{mobile:re},{passNumber:re}];}const page=pageNumber.parse(req.query.page);ok(res,{items:await VisitorPass.find(query).sort({createdAt:-1}).skip((page-1)*30).limit(30),total:await VisitorPass.countDocuments(query),page});}));
router.post('/visitors',requirePermission('visitors.create'),validate(visitorSchema),wrap(async(req,res)=>{
  assert(new Date(req.body.expectedExit)>new Date(),400,'Expected exit must be in the future.');const pass=await transaction(async session=>{const [p]=await VisitorPass.create([{...req.body,requestedBy:req.user._id,passNumber:await number('VP',session)}],{session});assignQR(p);await p.save({session});await event(req,p,'VISITOR_PASS_CREATED',session,'VisitorPass');return p;});ok(res,{pass,qr:await qrImage(pass)},'Visitor pass created.',201);
}));
router.get('/visitors/:id/qr',requirePermission('visitors.view'),wrap(async(req,res)=>{objectId.parse(req.params.id);const pass=await VisitorPass.findById(req.params.id);assert(pass,404,'Visitor pass not found.');ok(res,{pass,image:await qrImage(pass)});}));
for(const action of ['check-in','check-out'])router.post(`/visitors/:id/${action}`,requirePermission('visitors.move'),validate(z.object({gate:text}).strict()),enforceGate,wrap(async(req,res)=>{
  objectId.parse(req.params.id);const settings=await SystemSetting.findOne({key:'school'});assert((settings?.gates||['Main Gate']).includes(req.body.gate),400,'Invalid gate.');
  const pass=await transaction(async session=>{const q={_id:req.params.id,status:action==='check-in'?'REQUESTED':'CHECKED_IN'};if(action==='check-in')q.expectedExit={$gt:new Date()};const p=await VisitorPass.findOneAndUpdate(q,{$set:{status:action==='check-in'?'CHECKED_IN':'CHECKED_OUT',[action==='check-in'?'entryTime':'exitTime']:new Date()}},{new:true,session});assert(p,409,'Visitor cannot perform this operation.');await event(req,p,action==='check-in'?'VISITOR_ENTRY':'VISITOR_EXIT',session,'VisitorPass');return p;});ok(res,pass);
}));
const directorySchema=z.object({
 employeeId:text.max(40),name:text.max(100),staffRole:z.string().trim().max(100),designation:z.string().trim().max(200),
 mobile:z.string().regex(/^(?:\+?[1-9]\d{9,14})?$/),email:z.union([z.string().email(),z.literal('')]).transform(v=>v.toLowerCase()),
 photo:z.union([z.literal(''),z.string().regex(/^(\/api\/uploads\/[a-f0-9-]+\.(jpg|png|webp)|https:\/\/res\.cloudinary\.com\/[^\s]+)$/)]),
 address:z.string().trim().max(500),dateOfBirth:z.string().datetime().nullable(),dateOfJoining:z.string().datetime().nullable(),active:z.boolean()
}).strict();
router.patch('/staff-directory/:id/status',requirePermission('staff.manage'),validate(z.object({active:z.boolean()}).strict()),wrap(async(req,res)=>{
 objectId.parse(req.params.id);
 const record=await transaction(async session=>{
  const staff=await StaffMember.findOne({_id:req.params.id,deletedAt:null}).session(session);assert(staff,404,'Staff member not found.');
  if(!req.body.active)assert(!await StaffPass.exists({staff:staff._id,staffModel:'StaffMember',status:{$in:['REQUESTED','APPROVED','EXITED']}}).session(session),409,'Complete active movements before deactivating this staff member.');
  staff.active=req.body.active;await staff.save({session});await audit(req,'STAFF_DIRECTORY_STATUS_CHANGED',staff._id,{active:staff.active},session);return staff;
 });ok(res,record);
}));
router.put('/staff-directory/:id',requirePermission('staff.manage'),validate(directorySchema),wrap(async(req,res)=>{
 objectId.parse(req.params.id);
 const record=await transaction(async session=>{
  const current=await StaffMember.findOne({_id:req.params.id,deletedAt:null}).session(session);assert(current,404,'Staff member not found.');
  if(!req.body.active)assert(!await StaffPass.exists({staff:current._id,staffModel:'StaffMember',status:{$in:['REQUESTED','APPROVED','EXITED']}}).session(session),409,'Complete active movements before deactivating this staff member.');
  Object.assign(current,req.body);await current.save({session});await audit(req,'STAFF_DIRECTORY_UPDATED',current._id,{},session);return current;
 });ok(res,record);
}));
router.delete('/staff-directory/:id',requirePermission('staff.manage'),wrap(async(req,res)=>{
 objectId.parse(req.params.id);
 await transaction(async session=>{
  const current=await StaffMember.findOne({_id:req.params.id,deletedAt:null}).session(session);assert(current,404,'Staff member not found.');
  assert(!await StaffPass.exists({staff:current._id,staffModel:'StaffMember',status:{$in:['REQUESTED','APPROVED','EXITED']}}).session(session),409,'Complete active movements before deleting this staff member.');
  current.active=false;current.deletedAt=new Date();await current.save({session});await audit(req,'STAFF_DIRECTORY_DELETED',current._id,{},session);
 });ok(res,{},'Staff member removed; movement history retained.');
}));
router.post('/staff-directory',requirePermission('staff.manage'),validate(directorySchema),wrap(async(req,res)=>{
  const existing=await StaffMember.findOne({employeeId:req.body.employeeId});
  if(existing&&!existing.deletedAt)assert(false,409,'A staff member with this Staff ID already exists.');
  const record=await transaction(async session=>{
    let staff;
    if(existing&&existing.deletedAt){
      Object.assign(existing,{...req.body,deletedAt:null});
      await existing.save({session});
      staff=existing;
    } else {
      const [created]=await StaffMember.create([req.body],{session});
      staff=created;
    }
    await audit(req,'STAFF_DIRECTORY_CREATED',staff._id,{employeeId:staff.employeeId,name:staff.name},session);
    return staff;
  });
  ok(res,{...record.toObject(),hasPassToday:false},'Staff member added.',201);
}));
router.post('/staff-directory/sync-bus-staff',requirePermission('staff.manage'),wrap(async(req,res)=>{
  const drivers=await BusDriver.find().lean();
  let added=0,updated=0;
  await transaction(async session=>{
    for(const d of drivers){
      if(!d.staffId)continue;
      const rawMobile=d.mobile||d.phone||'';
      const formattedMobile=rawMobile?(rawMobile.startsWith('+')?rawMobile:`+91${rawMobile}`):'';
      const existing=await StaffMember.findOne({employeeId:d.staffId}).session(session);
      if(existing){
        let changed=false;
        if(existing.deletedAt){existing.deletedAt=null;changed=true;}
        if(!existing.active){existing.active=true;changed=true;}
        if(!existing.photo&&d.photo){existing.photo=d.photo;changed=true;}
        if(!existing.email&&d.email){existing.email=d.email.toLowerCase();changed=true;}
        if(!existing.mobile&&formattedMobile){existing.mobile=formattedMobile;changed=true;}
        if(!existing.staffRole){existing.staffRole='bus staff';changed=true;}
        if(!existing.designation){existing.designation=`Bus ${d.busNumber} Driver`;changed=true;}
        if(changed){await existing.save({session});updated++;}
      } else {
        await StaffMember.create([{
          employeeId:d.staffId,
          name:d.driverName,
          staffRole:'bus staff',
          designation:`Bus ${d.busNumber} Driver`,
          mobile:formattedMobile,
          email:d.email?d.email.toLowerCase():'',
          photo:d.photo||'',
          active:true,
          source:'Bus Staff Directory'
        }],{session});
        added++;
      }
    }
    await audit(req,'BUS_STAFF_SYNCED_TO_DIRECTORY',req.user._id,{added,updated,total:drivers.length},session);
  });
  ok(res,{added,updated,total:drivers.length},`Bus staff synced: ${added} added, ${updated} updated.`);
}));
export async function staffHasPassToday(staffId, session = null) {
  const today = schoolDate();
  const user = session ? await User.findById(staffId).session(session) : await User.findById(staffId);
  const member = session ? await StaffMember.findById(staffId).session(session) : await StaffMember.findById(staffId);
  const person = user || member;
  if (!person) return false;

  const staffIds = [person._id];
  const employeeId = person.employeeId;
  if (employeeId) {
    const users = session ? await User.find({ employeeId }).select('_id').session(session) : await User.find({ employeeId }).select('_id');
    const members = session ? await StaffMember.find({ employeeId }).select('_id').session(session) : await StaffMember.find({ employeeId }).select('_id');
    for (const u of users) staffIds.push(u._id);
    for (const m of members) staffIds.push(m._id);
  }

  const staffCondition = employeeId ? { $or: [{ employeeId }, { staff: { $in: staffIds } }] } : { staff: { $in: staffIds } };
  const dateCondition = {
    $or: [
      { passDate: today },
      { passDate: { $exists: false }, $expr: { $eq: [{ $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Kolkata' } }, today] } },
    ],
  };

  const query = { $and: [staffCondition, dateCondition] };
  return session ? await StaffPass.exists(query).session(session) : await StaffPass.exists(query);
}
router.get('/staff-directory',requirePermission('staff.manage'),wrap(async(req,res)=>{
  const today=schoolDate();
  const passesToday=await StaffPass.find({$or:[{passDate:today},{passDate:{$exists:false},$expr:{$eq:[{$dateToString:{format:'%Y-%m-%d',date:'$createdAt',timezone:'Asia/Kolkata'}},today]}}]}).select('staff employeeId');
  const passEmpIds=new Set(passesToday.map(p=>p.employeeId).filter(Boolean));
  const passStaffIds=new Set(passesToday.map(p=>String(p.staff)));
  const members=await StaffMember.find({deletedAt:null}).sort({name:1}).limit(1000);
  const items=members.map(m=>{const obj=m.toObject();obj.hasPassToday=passEmpIds.has(m.employeeId)||passStaffIds.has(String(m._id));return obj;});
  ok(res,{items});
}));
router.get('/staff-passes',requirePermission('staff.view'),wrap(async(req,res)=>{
  const query=can(req.user,'staff.approve')||can(req.user,'staff.move')?{}:{staff:req.user._id};
  if(req.query.status)query.status=z.enum(['REQUESTED','APPROVED','EXITED','RETURNED']).parse(req.query.status);
  else if(req.query.excludePending==='true')query.status={$ne:'REQUESTED'};
  const page=req.query.page?pageNumber.parse(req.query.page):1;
  const limit=req.query.limit?Math.min(parseInt(req.query.limit,10)||20,100):20;
  const total=await StaffPass.countDocuments(query);
  const items=await StaffPass.find(query).populate('staff','name employeeId').populate('approvedBy','name').sort({createdAt:-1}).skip((page-1)*limit).limit(limit);
  ok(res,{items,total,page,limit});
}));
router.get('/staff-passes/:id/print',requirePermission('staff.view'),wrap(async(req,res)=>{
 objectId.parse(req.params.id);
 const scope=can(req.user,'staff.approve')||can(req.user,'staff.move')?{}:{staff:req.user._id};
 const pass=await StaffPass.findOne({_id:req.params.id,...scope}).populate('staff','name employeeId active').populate('approvedBy','name');
 assert(pass,404,'Staff pass not found.');assert((['APPROVED'].includes(pass.status)||(pass.status==='REQUESTED'&&pass.staffVerifiedAt))&&(!pass.expectedReturn||pass.expectedReturn>new Date()),409,'Only approved, unexpired staff passes can be printed.');assert(pass.staff?.active,409,'Staff member is inactive.');
 if(!pass.qr?.tokenHash || !pass.qr?.generatedAt){
   assignQR(pass);
   await pass.save();
 }
 const image=await qrImage(pass);
 const data=pass.toObject ? pass.toObject() : {...pass};
 data.image=image;
 data.qrImage=image;
 ok(res,data);
}));
const staffOTPLimit=rateLimit({windowMs:15*60000,limit:20});
router.post('/staff-passes/send-otp',requirePermission('staff.request'),staffOTPLimit,validate(staffSchema.extend({channel:z.enum(['sms','email'])})),wrap(async(req,res)=>{
 const {channel,...body}=req.body;assert(!body.expectedReturn||new Date(body.expectedReturn)>new Date(),400,'Expected return must be in the future.');
 assert(!await staffHasPassToday(body.staff),409,'A gate pass has already been generated for this staff member today. Only one gate pass per day is permitted.');
 ok(res,await sendStaffOTP(req,body,channel));
}));
router.post('/staff-passes',requirePermission('staff.request'),staffOTPLimit,validate(staffSchema.extend({challengeId:objectId,otp:z.string().regex(/^\d{6}$/)})),wrap(async(req,res)=>{
  const {challengeId,otp,...passBody}=req.body;const challenge=await validateStaffOTP(req,passBody,challengeId,otp);
  assert(admins.includes(req.user.role)||can(req.user,'staff.manage')||req.body.staff===String(req.user._id),403,'You can request movement only for yourself.');assert(!req.body.expectedReturn||new Date(req.body.expectedReturn)>new Date(),400,'Expected return must be in the future.');
  const staffUser=await User.findOne({_id:req.body.staff,active:true});
  const staffMember=(admins.includes(req.user.role)||can(req.user,'staff.manage'))?await StaffMember.findOne({_id:req.body.staff,active:true}):null;
  const person=staffUser||staffMember;assert(person,404,'Active staff member not found.');
  const staffModel=staffUser?'User':'StaffMember';
  const passDate=schoolDate();
  const pass=await transaction(async session=>{
    assert(!await staffHasPassToday(req.body.staff,session),409,'A gate pass has already been generated for this staff member today. Only one gate pass per day is permitted.');
    const consumed=await StaffOTP.updateOne({_id:challenge._id,digest:challenge.digest,consumed:false,expiresAt:{$gt:new Date()}},{$set:{consumed:true}},{session});
    assert(consumed.modifiedCount===1,409,'OTP already used or expired.');
    const [p]=await StaffPass.create([{...passBody,employeeId:person.employeeId,passDate,status:'APPROVED',approvedBy:req.user._id,staffVerifiedAt:new Date(),staffModel,requestedBy:req.user._id,passNumber:await number('SP',session)}],{session});
    assignQR(p);
    await p.save({session});
    await event(req,p,'STAFF_APPROVED',session,'StaffPass');
    return p;
  }).catch(error=>{
    if(error.code===11000&&(error.keyPattern?.employeeId||error.keyPattern?.staff)&&error.keyPattern?.passDate)
      assert(false,409,'A gate pass has already been generated for this staff member today. Only one gate pass per day is permitted.');
    throw error;
  });
  ok(res,pass,'Staff gate pass verified and ready for exit.',201);
}));
for(const [action,from,to] of [['approve','REQUESTED','APPROVED'],['exit','APPROVED','EXITED'],['return','EXITED','RETURNED']])router.post(`/staff-passes/:id/${action}`,action==='approve'?requirePermission('staff.approve'):(req,res,next)=>{if(can(req.user,'staff.move')||can(req.user,'gate.move'))return next();return res.status(403).json({success:false,message:'Forbidden',data:{}});},validate(z.object({gate:text.optional()}).strict()),wrap(async(req,res)=>{
  objectId.parse(req.params.id);if(action!=='approve'){assert(!assignedGateFor(req.user)||req.body.gate===assignedGateFor(req.user),403,'Use your assigned gate.');const settings=await SystemSetting.findOne({key:'school'});assert((settings?.gates||['Main Gate']).includes(req.body.gate),400,'Select a valid gate.');}
  const pass=await transaction(async session=>{const update={status:to};if(action==='approve')update.approvedBy=req.user._id;else update[action==='exit'?'exitTime':'returnTime']=new Date();const q={_id:req.params.id,status:from};if(action==='exit')q.$or=[{expectedReturn:null},{expectedReturn:{$gt:new Date()}}];const p=await StaffPass.findOneAndUpdate(q,update,{new:true,session});assert(p,409,'Invalid staff movement transition.');if(action==='approve'&&(!p.qr?.tokenHash||!p.qr?.generatedAt)){assignQR(p);await p.save({session});}assert(action!=='approve'||String(p.staff)!==String(req.user._id),403,'Another administrator must approve your movement.');if(action==='approve'&&p.staffModel==='StaffMember'){const member=await StaffMember.findById(p.staff).session(session);assert(member&&member.employeeId!==req.user.employeeId&&(!member.email||member.email.toLowerCase()!==req.user.email?.toLowerCase()),403,'Another administrator must approve your movement.');}await event(req,p,`STAFF_${to}`,session,'StaffPass');return p;});ok(res,pass);
}));
export default router;
