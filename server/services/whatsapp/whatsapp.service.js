import { GatePass, Notification, SystemSetting } from "../../models/index.js";
import * as meta from "./providers/metaProvider.js";
import { apitxtWhatsAppReady, normalizeWhatsAppMobile, sendApitxtTemplate } from "../birthday/apitxt.js";

export async function sendWhatsAppMessage({
  mobile,
  message,
  template,
  variables,
  otp,
  gatePass,
  event = "MESSAGE",
}) {
  const provider = process.env.WHATSAPP_PROVIDER || "none";
  const configured =
    provider === "meta" &&
    process.env.WHATSAPP_API_URL &&
    process.env.WHATSAPP_TOKEN &&
    process.env.WHATSAPP_SENDER;
  const record = await Notification.create({
    gatePass,
    recipient: mobile,
    event,
    provider,
    status: configured ? "PENDING" : "UNCONFIGURED",
  });
  if (!configured) return { status: "UNCONFIGURED" };
  try {
    const result = await meta.send({
      mobile,
      message,
      template,
      variables,
      otp,
    });
    record.status = "SENT";
    record.providerMessageId = result.messageId;
  } catch {
    record.status = "FAILED";
    record.error =
      "Provider delivery request failed. Check provider configuration and dashboard.";
  }
  await record.save();
  // Never persist message bodies, OTPs, secure links, authorization headers or raw provider responses.
  return { status: record.status, id: record._id };
}

async function sendParentExitApitxt(pass, settings) {
  const waConfig = settings?.parentExitWhatsApp || {};
  const templateName = String(waConfig.templateName || process.env.APITXT_PARENT_EXIT_TEMPLATE || "").trim();
  const language = String(waConfig.language || process.env.APITXT_PARENT_EXIT_LANGUAGE || "en").trim() || "en";
  const headerImageUrl = String(waConfig.headerImageUrl || "").trim() || undefined;
  const normalizedMobile = normalizeWhatsAppMobile(pass.student?.primaryMobile);
  const recipient = pass.student?.primaryMobile || (normalizedMobile ? `+${normalizedMobile}` : "unconfigured");

  if (!apitxtWhatsAppReady() || !templateName || !normalizedMobile) {
    const errorMsg = !apitxtWhatsAppReady()
      ? "APITxT WhatsApp credentials are not configured."
      : !templateName
        ? "Parent exit WhatsApp template name is missing in School Settings."
        : "Student registered parent mobile number is missing.";

    const record = await Notification.create({
      gatePass: pass._id,
      recipient,
      event: "STUDENT_EXITED",
      provider: "apitxt-whatsapp",
      status: "UNCONFIGURED",
      error: errorMsg,
    });
    await GatePass.updateOne({ _id: pass._id }, { $set: { parentWhatsAppStatus: "UNCONFIGURED" } });
    return { status: "UNCONFIGURED", parentWhatsAppStatus: "UNCONFIGURED", id: record._id, provider: "apitxt-whatsapp" };
  }

  const record = await Notification.create({
    gatePass: pass._id,
    recipient,
    event: "STUDENT_EXITED",
    provider: "apitxt-whatsapp",
    status: "PENDING",
  });

  const exitDate = pass.timing?.actualExit || pass.timing?.requestedExit || new Date();
  const exitTime = new Date(exitDate).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
  const exitGate = pass.timing?.exitGate || "Main Gate";
  const guardianText = `${pass.guardian?.name || "Parent"}${pass.guardian?.type ? ` (${pass.guardian.type})` : ""}`;

  try {
    const requestId = await sendApitxtTemplate({
      mobile: normalizedMobile,
      templateName,
      language,
      headerImageUrl,
      bodyParams: [
        pass.student.name,
        `${pass.student.className}-${pass.student.section}`,
        guardianText,
        `${exitTime} IST (${exitGate})`,
        `${pass.gatePassNumber} · ${pass.reason}`,
      ],
    });
    record.status = "SENT";
    record.providerMessageId = requestId;
  } catch (error) {
    record.status = "FAILED";
    record.error = error?.safeMessage || error?.message || "Parent WhatsApp delivery failed.";
  }

  await record.save();
  await GatePass.updateOne({ _id: pass._id }, { $set: { parentWhatsAppStatus: record.status } });
  return { status: record.status, parentWhatsAppStatus: record.status, id: record._id, provider: "apitxt-whatsapp" };
}

export async function notifyPass(pass, event, suffix = "") {
  await pass.populate("student");
  if (!pass.student) return { status: "FAILED" };
  const settings = await SystemSetting.findOne({ key: "school" }).lean();

  if (event === "STUDENT_EXITED" && settings?.parentExitWhatsApp?.enabled) {
    return sendParentExitApitxt(pass, settings);
  }

  const variables = {
    studentName: pass.student.name,
    classSection: `${pass.student.className}-${pass.student.section}`,
    passNumber: pass.gatePassNumber,
    reason: pass.reason,
    schoolName: settings?.schoolName || "Shree Ram Public School",
    exitTime: (pass.timing?.actualExit || pass.timing?.requestedExit || new Date()).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
    }),
  };
  if (pass.recurring?.enabled) {
    suffix = `Reusable ${pass.recurring.period.toLowerCase()} pass: ${pass.passDate} to ${pass.recurring.endDate}, daily exit from ${pass.recurring.exitTime} IST. One exit per day.\n${suffix}`;
  }
  const key = {
    GATE_PASS_REQUESTED: "requested",
    GATE_PASS_APPROVED: "approved",
    STUDENT_EXITED: "exited",
    STUDENT_RETURNED: "returned",
  }[event];
  const template = settings?.notificationTemplates?.[key];
  const body = template
    ? template.replace(/\{\{(\w+)\}\}/g, (all, name) => variables[name] || all)
    : `Dear Parent,\n${event.replaceAll("_", " ")}\nStudent: ${variables.studentName}\nClass: ${variables.classSection}\nPass: ${pass.gatePassNumber}`;
  return sendWhatsAppMessage({
    mobile: pass.student.primaryMobile,
    gatePass: pass._id,
    event,
    message: `${body}\n${suffix}\n${variables.schoolName}\n${settings?.address || "Kanhra-Badhra Road, Charkhi Dadri"}`,
  });
}
