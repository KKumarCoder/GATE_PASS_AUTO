import {Student,StaffMember,BirthdayConfig,BirthdayDelivery} from '../../models/index.js';
import {birthdayCard} from './card.js';
import {sendBirthday,birthdayProviderReady} from './provider.js';
export function schoolClock(now=new Date()) {
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
 return {day:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`,month:Number(parts.month),date:Number(parts.day)};
}
export function birthdayFilter(clock) {
 return {status:'ACTIVE',dateOfBirth:{$type:'date'},$expr:{$and:[{$eq:[{$month:'$dateOfBirth'},clock.month]},{$eq:[{$dayOfMonth:'$dateOfBirth'},clock.date]}]}};
}
export function staffBirthdayFilter(clock) {
 return {active:true,dateOfBirth:{$type:'date'},$expr:{$and:[{$eq:[{$month:'$dateOfBirth'},clock.month]},{$eq:[{$dayOfMonth:'$dateOfBirth'},clock.date]}]}};
}
export const defaultBirthdayConfig={
  enabled:false,
  sendTime:'07:00',
  background:'https://res.cloudinary.com/wtm7u1ie/image/upload/v1795148774/srps-gatepass/uploads/48f2d285-8fdd-445b-81f7-20f50b4450a2.jpg',
  wishesFrom:'Shree Ram Public School',
  templateName:'',
  language:'en',
  templateMode:'class_mapped',
  selectedTemplate:'senior',
  classRules:{
    junior:['BALVATIKA 1','BALVATIKA 2','BALVATIKA 3','1','1st','2','3','4','5'],
    senior:['6','7','8','9','10','11','12'],
    purple:[],
    landscape:[],
    staff:[]
  }
};
export async function deliverBirthdays({now=new Date(),retryId,manualId,render=birthdayCard,send=sendBirthday,ready=birthdayProviderReady}={}) {
 const config=await BirthdayConfig.findOne({key:'school'}).lean();
 const clock=schoolClock(now);
 if(!config || !ready() || !config.background || !config.templateName) return;
 if(!manualId && (!config.enabled || clock.time<config.sendTime)) return;

 let recipients = [];
 if(manualId || retryId) {
   const targetId = manualId || retryId;
   const s = await Student.findOne({...birthdayFilter(clock), _id: targetId}).lean();
   if(s) {
     recipients.push({...s, isStaff: false, mobileNum: s.primaryMobile});
   } else {
     const st = await StaffMember.findOne({...staffBirthdayFilter(clock), _id: targetId}).lean();
     if(st) {
       recipients.push({...st, isStaff: true, mobileNum: st.mobile});
     }
   }
 } else {
   const [activeStudents, activeStaff] = await Promise.all([
     Student.find(birthdayFilter(clock)).lean(),
     StaffMember.find(staffBirthdayFilter(clock)).lean()
   ]);
   recipients = [
     ...activeStudents.map(s => ({...s, isStaff: false, mobileNum: s.primaryMobile})),
     ...activeStaff.map(st => ({...st, isStaff: true, mobileNum: st.mobile}))
   ];
 }

 for(const person of recipients) {
  const id=`${clock.day}:${person._id}`;
  let record;
  if(manualId) {
   record=await BirthdayDelivery.findOneAndUpdate({_id:id,status:'FAILED'},{$set:{status:'PROCESSING',error:''}},{new:true});
   if(!record){try{record=await BirthdayDelivery.create({_id:id,student:person._id,day:clock.day,recipient:person.mobileNum,status:'PROCESSING'});}catch(e){if(e.code===11000)continue;throw e;}}
  }
  else if(retryId) record=await BirthdayDelivery.findOneAndUpdate({_id:id,status:'FAILED'},{$set:{status:'PROCESSING',error:''}},{new:true});
  else {try{record=await BirthdayDelivery.create({_id:id,student:person._id,day:clock.day,recipient:person.mobileNum,status:'PROCESSING'});}catch(e){if(e.code===11000)continue;throw e;}}
  if(!record)continue;
  try {
   if(!/^\+[1-9]\d{7,14}$/.test(person.mobileNum))throw new Error('Invalid registered mobile.');
   const card=await render(person,config);
   const providerMessageId=await send({mobile:person.mobileNum,card,config,student:person});
   // Persist failures after submission must not turn an accepted message into a retryable failure.
   try{await BirthdayDelivery.updateOne({_id:id},{$set:{status:'SENT',providerMessageId,error:''}});}catch{continue;}
  }catch(error){await BirthdayDelivery.updateOne({_id:id},{$set:{status:error.ambiguous?'UNKNOWN':'FAILED',error:error.safeMessage || (error.ambiguous?'Submission outcome unknown. Check the provider dashboard before taking action.':'Could not submit. Check registered mobile, uploaded images and WhatsApp template configuration.')}});}
 }
}
