"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.whatsappConfigured = whatsappConfigured;
exports.whatsappVerifyToken = whatsappVerifyToken;
exports.sendWhatsAppText = sendWhatsAppText;
exports.listWhatsAppNumbers = listWhatsAppNumbers;
exports.saveInboundWhatsAppMessage = saveInboundWhatsAppMessage;
exports.updateWhatsAppStatus = updateWhatsAppStatus;
const env_1 = require("../config/env");
const models_1 = require("../db/models");
const GRAPH_API = "https://graph.facebook.com/v19.0";
function whatsappConfigured() {
    return Boolean(whatsAppToken());
}
function whatsAppToken() {
    return env_1.env.WHATSAPP_ACCESS_TOKEN || env_1.env.FACEBOOK_ACCESS_TOKEN;
}
function whatsappVerifyToken() {
    return env_1.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || "grand-bazaar-whatsapp-verify";
}
async function graphPost(path, body) {
    const token = whatsAppToken();
    if (!token)
        throw new Error("WHATSAPP_ACCESS_TOKEN غير مضبوط — ضيفه في .env أو استخدم FACEBOOK_ACCESS_TOKEN");
    const response = await fetch(`${GRAPH_API}/${path}`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({})));
    if (!response.ok || data?.error) {
        throw new Error(data?.error?.message || `WhatsApp API error (${response.status})`);
    }
    return data;
}
/** إرسال رسالة نصية عبر WhatsApp Cloud API وحفظها في القاعدة */
async function sendWhatsAppText(opts) {
    const phoneNumberId = opts.phoneNumberId || env_1.env.WHATSAPP_PHONE_NUMBER_ID;
    if (!phoneNumberId) {
        throw new Error("معرّف رقم الواتساب (phone_number_id) مطلوب — اختر رقماً من GET /whatsapp/numbers");
    }
    const data = await graphPost(`${phoneNumberId}/messages`, {
        messaging_product: "whatsapp",
        to: opts.to.replace(/\D/g, ""),
        type: "text",
        text: { body: opts.message },
    });
    const waMessageId = data.messages?.[0]?.id ?? `wa_outbound_${Date.now()}`;
    try {
        await models_1.WhatsAppMessage.create({
            messageId: waMessageId,
            from: phoneNumberId,
            to: opts.to,
            text: opts.message,
            timestamp: new Date(),
            direction: "outbound",
            status: "sent",
            phoneNumberId,
            conversationId: null,
            rawData: data,
        });
    }
    catch {
        // فشل الحفظ مش فشل إرسال — المتجر يفضل شغال
    }
    return { messageId: waMessageId };
}
/** جلب أرقام الواتساب بيزنس المسجلة على الحساب من Graph API */
async function listWhatsAppNumbers() {
    const token = whatsAppToken();
    if (!token)
        return [];
    try {
        const url = `${GRAPH_API}/me/businesses?fields=owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name,quality_rating}}&access_token=${encodeURIComponent(token)}`;
        const response = await fetch(url);
        const data = (await response.json());
        if (!response.ok || data.error || !data.data?.length)
            return [];
        const numbers = [];
        for (const business of data.data) {
            const accounts = business.owned_whatsapp_business_accounts?.data ?? [];
            for (const account of accounts) {
                for (const phone of account.phone_numbers?.data ?? []) {
                    numbers.push({
                        id: phone.id,
                        display_phone_number: phone.display_phone_number ?? phone.id,
                        verified_name: phone.verified_name ?? "",
                        quality_rating: phone.quality_rating ?? "UNKNOWN",
                        business_account_id: account.id,
                        business_name: business.name ?? "",
                    });
                }
            }
        }
        return numbers;
    }
    catch {
        return [];
    }
}
/** حفظ رسالة واردة من الـ webhook في قاعدة البيانات */
async function saveInboundWhatsAppMessage(message, metadata) {
    const messageId = String(message.id ?? `wa_in_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const from = String(message.from ?? message.from_user_id ?? "unknown");
    const to = String(message.to ?? metadata.phone_number_id ?? "unknown");
    const text = message.text?.body ??
        (typeof message.type === "string" ? `[${message.type}]` : "");
    const timestampSeconds = Number(message.timestamp);
    const timestamp = Number.isFinite(timestampSeconds) ? new Date(timestampSeconds * 1000) : new Date();
    const phoneNumberId = String(metadata.phone_number_id ?? "");
    const existing = await models_1.WhatsAppMessage.findOne({ where: { messageId } });
    if (existing)
        return;
    await models_1.WhatsAppMessage.create({
        messageId,
        from,
        to,
        text,
        timestamp,
        direction: "inbound",
        status: String(message.status ?? "received"),
        phoneNumberId: phoneNumberId || null,
        conversationId: message.conversation?.id ?? null,
        rawData: message,
    });
}
/** تحديث حالة رسالة (delivered/read) من webhook الـ status */
async function updateWhatsAppStatus(statusUpdate) {
    const messageId = statusUpdate.id ? String(statusUpdate.id) : null;
    const status = statusUpdate.status ? String(statusUpdate.status) : null;
    if (!messageId || !status)
        return;
    const existing = await models_1.WhatsAppMessage.findOne({ where: { messageId } });
    if (existing) {
        await existing.update({ status });
    }
}
//# sourceMappingURL=whatsapp.js.map