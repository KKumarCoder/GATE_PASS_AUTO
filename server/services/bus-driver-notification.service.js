import { BusDriver, GatePass, Notification, SystemSetting } from "../models/index.js";
import { isEmailOTPConfigured } from "../config/env.js";
import { sendEmailMessage } from "./email.service.js";
import { apitxtWhatsAppReady, normalizeWhatsAppMobile, sendApitxtTemplate } from "./birthday/apitxt.js";

const completedExit = { $in: ["EXITED", "NO_RETURN_REQUIRED"] };

function formatExitTime(actualExit) {
  return new Date(actualExit).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

async function sendDriverEmailNotice(passId, gate, retry = false) {
  const expectedStatus = retry ? { $in: ["FAILED", "UNCONFIGURED"] } : "PENDING";
  const pass = await GatePass.findOneAndUpdate(
    {
      _id: passId,
      $or: [{ status: completedExit }, { "recurring.enabled": true, "timing.actualExit": { $exists: true } }],
      busNumber: { $type: "string", $ne: "" },
      busDriverNoticeStatus: expectedStatus,
    },
    { $set: { busDriverNoticeStatus: "SENDING" } },
    { new: true },
  ).populate("student");

  if (!pass) {
    return { status: "ALREADY_SENT", message: "Bus driver email notification is not available for retry." };
  }

  if (!pass.student) {
    await GatePass.updateOne(
      { _id: pass._id, busDriverNoticeStatus: "SENDING" },
      { $set: { busDriverNoticeStatus: "FAILED" } },
    );
    await Notification.create({
      gatePass: pass._id,
      recipient: "unavailable",
      event: "BUS_DRIVER_EXIT_NOTICE",
      provider: "smtp-email",
      status: "FAILED",
      error: "Student record was deleted; the historical exit notice cannot be sent.",
    });
    return { status: "FAILED", message: "The student record was deleted; this historical exit notice cannot be sent." };
  }

  const driver = await BusDriver.findOne({ busNumber: pass.busNumber });
  if (!isEmailOTPConfigured() || !driver?.email) {
    await GatePass.updateOne(
      { _id: pass._id, busDriverNoticeStatus: "SENDING" },
      { $set: { busDriverNoticeStatus: "UNCONFIGURED" } },
    );
    await Notification.create({
      gatePass: pass._id,
      recipient: driver?.email || "unconfigured",
      event: "BUS_DRIVER_EXIT_NOTICE",
      provider: "smtp-email",
      status: "UNCONFIGURED",
      error: !isEmailOTPConfigured()
        ? "SMTP email delivery is not configured."
        : "Bus driver email is missing.",
    });
    return { status: "UNCONFIGURED", message: "Bus driver email or SMTP settings are missing." };
  }

  const notification = await Notification.create({
    gatePass: pass._id,
    recipient: driver.email,
    event: "BUS_DRIVER_EXIT_NOTICE",
    provider: "smtp-email",
    status: "PENDING",
  });
  const localTime = formatExitTime(pass.timing.actualExit);
  try {
    await sendEmailMessage({
      to: driver.email,
      subject: `Student has left campus · Bus ${pass.busNumber}`,
      text: [
        "Shree Ram Public School — student departure notification",
        "",
        `Bus number: ${pass.busNumber}`,
        `Student: ${pass.student.name}`,
        `Class: ${pass.student.className}-${pass.student.section}`,
        `Village: ${pass.student.villageName || "Not recorded"}`,
        `Gate pass: ${pass.gatePassNumber}`,
        `Reason: ${pass.reason}`,
        `Exit recorded: ${localTime} IST`,
        `Gate: ${gate}`,
        "",
        "The student has exited campus. Please do not wait for this student on the bus route.",
      ].join("\n"),
    });
  } catch {
    notification.status = "FAILED";
    notification.error = "Bus driver email delivery failed. Check SMTP configuration and notifications.";
    await notification.save();
    await GatePass.updateOne(
      { _id: pass._id, busDriverNoticeStatus: "SENDING" },
      { $set: { busDriverNoticeStatus: "FAILED" } },
    );
    return { status: "FAILED", message: "Exit recorded, but the bus driver email could not be sent." };
  }

  notification.status = "SENT";
  await notification.save();
  await GatePass.updateOne(
    { _id: pass._id, busDriverNoticeStatus: "SENDING" },
    { $set: { busDriverNoticeStatus: "SENT" } },
  );
  return { status: "SENT", message: "Bus driver has been notified by email." };
}

export async function sendDriverWhatsAppNotice(passId, gate, retry = false) {
  const statusCondition = retry
    ? { busDriverWhatsAppStatus: { $in: ["PENDING", "FAILED", "UNCONFIGURED", "DISABLED"] } }
    : {
        $or: [
          { busDriverWhatsAppStatus: { $in: ["PENDING", null] } },
          { busDriverWhatsAppStatus: { $exists: false } },
        ],
      };

  const pass = await GatePass.findOneAndUpdate(
    {
      _id: passId,
      busNumber: { $type: "string", $ne: "" },
      $and: [
        { $or: [{ status: completedExit }, { "recurring.enabled": true, "timing.actualExit": { $exists: true } }] },
        statusCondition,
      ],
    },
    { $set: { busDriverWhatsAppStatus: "SENDING" } },
    { new: true },
  ).populate("student");

  if (!pass) {
    const existing = await GatePass.findById(passId).select("busDriverWhatsAppStatus").lean();
    return {
      status: existing?.busDriverWhatsAppStatus || "ALREADY_SENT",
      message: "Bus driver WhatsApp notification is not available for retry.",
    };
  }

  if (!pass.student) {
    await GatePass.updateOne(
      { _id: pass._id, busDriverWhatsAppStatus: "SENDING" },
      { $set: { busDriverWhatsAppStatus: "FAILED" } },
    );
    await Notification.create({
      gatePass: pass._id,
      recipient: "unavailable",
      event: "BUS_DRIVER_EXIT_WHATSAPP",
      provider: "apitxt-whatsapp",
      status: "FAILED",
      error: "Student record was deleted; the historical exit WhatsApp notice cannot be sent.",
    });
    return { status: "FAILED", message: "Student record deleted." };
  }

  const [driver, settings] = await Promise.all([
    BusDriver.findOne({ busNumber: pass.busNumber }).lean(),
    SystemSetting.findOne({ key: "school" }).lean(),
  ]);

  const waConfig = settings?.busDriverWhatsApp || {};
  const templateName = String(waConfig.templateName || process.env.APITXT_BUS_DRIVER_TEMPLATE || "").trim();
  const language = String(waConfig.language || process.env.APITXT_BUS_DRIVER_LANGUAGE || "en").trim() || "en";
  const headerImageUrl = String(waConfig.headerImageUrl || "").trim() || undefined;
  const globalEnabled = Boolean(waConfig.enabled);
  const driverEnabled = driver ? driver.whatsappEnabled !== false : false;

  if (!globalEnabled || !driverEnabled) {
    await GatePass.updateOne(
      { _id: pass._id, busDriverWhatsAppStatus: "SENDING" },
      { $set: { busDriverWhatsAppStatus: "DISABLED" } },
    );
    return {
      status: "DISABLED",
      message: !globalEnabled
        ? "Bus driver WhatsApp alerts are disabled in School Settings."
        : "WhatsApp alerts are disabled for this driver.",
    };
  }

  const rawMobile = driver?.whatsappNumber || driver?.mobile || driver?.phone || "";
  const normalizedMobile = normalizeWhatsAppMobile(rawMobile);

  if (!apitxtWhatsAppReady() || !templateName || !normalizedMobile) {
    const errorMsg = !apitxtWhatsAppReady()
      ? "APITxT WhatsApp credentials are not configured."
      : !templateName
        ? "Bus driver WhatsApp template name is missing in School Settings."
        : "Bus driver WhatsApp mobile number is missing.";

    await GatePass.updateOne(
      { _id: pass._id, busDriverWhatsAppStatus: "SENDING" },
      { $set: { busDriverWhatsAppStatus: "UNCONFIGURED" } },
    );
    await Notification.create({
      gatePass: pass._id,
      recipient: normalizedMobile ? `+${normalizedMobile}` : "unconfigured",
      event: "BUS_DRIVER_EXIT_WHATSAPP",
      provider: "apitxt-whatsapp",
      status: "UNCONFIGURED",
      error: errorMsg,
    });
    return { status: "UNCONFIGURED", message: errorMsg };
  }

  const notification = await Notification.create({
    gatePass: pass._id,
    recipient: `+${normalizedMobile}`,
    event: "BUS_DRIVER_EXIT_WHATSAPP",
    provider: "apitxt-whatsapp",
    status: "PENDING",
  });

  const localTime = formatExitTime(pass.timing.actualExit);
  const bodyParams = [
    pass.student.name,
    `${pass.student.className}-${pass.student.section}`,
    pass.busNumber,
    pass.student.villageName || "Not recorded",
    `${localTime} IST (${gate})`,
    `${pass.gatePassNumber} · ${pass.reason}`,
  ];

  try {
    const requestId = await sendApitxtTemplate({
      mobile: normalizedMobile,
      templateName,
      language,
      headerImageUrl,
      bodyParams,
    });
    notification.status = "SENT";
    notification.providerMessageId = requestId;
    await notification.save();
    await GatePass.updateOne(
      { _id: pass._id, busDriverWhatsAppStatus: "SENDING" },
      { $set: { busDriverWhatsAppStatus: "SENT" } },
    );
    return { status: "SENT", message: "Bus driver has been notified on WhatsApp." };
  } catch (error) {
    notification.status = "FAILED";
    notification.error = error?.safeMessage || error?.message || "Bus driver WhatsApp delivery failed.";
    await notification.save();
    await GatePass.updateOne(
      { _id: pass._id, busDriverWhatsAppStatus: "SENDING" },
      { $set: { busDriverWhatsAppStatus: "FAILED" } },
    );
    return { status: "FAILED", message: "Exit recorded, but bus driver WhatsApp notification failed." };
  }
}

export async function sendBusDriverExitNotice(passId, gate, retry = false) {
  const [emailResult, whatsappResult] = await Promise.all([
    sendDriverEmailNotice(passId, gate, retry),
    sendDriverWhatsAppNotice(passId, gate, retry),
  ]);

  return {
    status: emailResult.status,
    message: emailResult.message,
    whatsappStatus: whatsappResult.status,
    whatsappMessage: whatsappResult.message,
  };
}
