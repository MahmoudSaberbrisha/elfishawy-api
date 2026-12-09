import { env } from "../config/env";
import { WhatsAppMessage } from "../db/models";

const GRAPH_API = "https://graph.facebook.com/v19.0";

export function whatsappConfigured(): boolean {
  return Boolean(whatsAppToken());
}

function whatsAppToken(): string {
  return env.WHATSAPP_ACCESS_TOKEN || env.FACEBOOK_ACCESS_TOKEN;
}

export function whatsappVerifyToken(): string {
  return env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || "grand-bazaar-whatsapp-verify";
}

interface GraphError {
  error?: { message?: string; code?: number };
}

async function graphPost(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const token = whatsAppToken();
  if (!token) throw new Error("WHATSAPP_ACCESS_TOKEN غير مضبوط — ضيفه في .env أو استخدم FACEBOOK_ACCESS_TOKEN");
  const response = await fetch(`${GRAPH_API}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & GraphError;
  if (!response.ok || data?.error) {
    throw new Error(data?.error?.message || `WhatsApp API error (${response.status})`);
  }
  return data;
}

/** إرسال رسالة نصية عبر WhatsApp Cloud API وحفظها في القاعدة */
export async function sendWhatsAppText(opts: {
  to: string;
  message: string;
  phoneNumberId?: string | null;
}): Promise<{ messageId: string }> {
  const phoneNumberId = opts.phoneNumberId || env.WHATSAPP_PHONE_NUMBER_ID;
  if (!phoneNumberId) {
    throw new Error("معرّف رقم الواتساب (phone_number_id) مطلوب — اختر رقماً من GET /whatsapp/numbers");
  }
  const data = await graphPost(`${phoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    to: opts.to.replace(/\D/g, ""),
    type: "text",
    text: { body: opts.message },
  });

  const waMessageId =
    (data.messages as Array<{ id?: string }> | undefined)?.[0]?.id ?? `wa_outbound_${Date.now()}`;

  try {
    await WhatsAppMessage.create({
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
  } catch {
    // فشل الحفظ مش فشل إرسال — المتجر يفضل شغال
  }

  return { messageId: waMessageId };
}

export interface WhatsAppPhoneNumber {
  id: string;
  display_phone_number: string;
  verified_name: string;
  quality_rating: string;
  business_account_id: string | null;
  business_name: string;
}

/** جلب أرقام الواتساب بيزنس المسجلة على الحساب من Graph API */
export async function listWhatsAppNumbers(): Promise<WhatsAppPhoneNumber[]> {
  const token = whatsAppToken();
  if (!token) return [];
  try {
    const url = `${GRAPH_API}/me/businesses?fields=owned_whatsapp_business_accounts{id,name,phone_numbers{id,display_phone_number,verified_name,quality_rating}}&access_token=${encodeURIComponent(token)}`;
    const response = await fetch(url);
    const data = (await response.json()) as {
      data?: Array<{
        name?: string;
        owned_whatsapp_business_accounts?: {
          data?: Array<{
            id: string;
            phone_numbers?: {
              data?: Array<{ id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string }>;
            };
          }>;
        };
      }>;
      error?: { message?: string };
    };
    if (!response.ok || data.error || !data.data?.length) return [];
    const numbers: WhatsAppPhoneNumber[] = [];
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
  } catch {
    return [];
  }
}

/** حفظ رسالة واردة من الـ webhook في قاعدة البيانات */
export async function saveInboundWhatsAppMessage(message: Record<string, unknown>, metadata: Record<string, unknown>): Promise<void> {
  const messageId = String(message.id ?? `wa_in_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const from = String(message.from ?? message.from_user_id ?? "unknown");
  const to = String(message.to ?? metadata.phone_number_id ?? "unknown");
  const text =
    (message.text as { body?: string } | undefined)?.body ??
    (typeof message.type === "string" ? `[${message.type}]` : "");
  const timestampSeconds = Number(message.timestamp);
  const timestamp = Number.isFinite(timestampSeconds) ? new Date(timestampSeconds * 1000) : new Date();
  const phoneNumberId = String(metadata.phone_number_id ?? "");

  const existing = await WhatsAppMessage.findOne({ where: { messageId } });
  if (existing) return;

  await WhatsAppMessage.create({
    messageId,
    from,
    to,
    text,
    timestamp,
    direction: "inbound",
    status: String(message.status ?? "received"),
    phoneNumberId: phoneNumberId || null,
    conversationId: (message.conversation as { id?: string } | undefined)?.id ?? null,
    rawData: message,
  });
}

/** تحديث حالة رسالة (delivered/read) من webhook الـ status */
export async function updateWhatsAppStatus(statusUpdate: Record<string, unknown>): Promise<void> {
  const messageId = statusUpdate.id ? String(statusUpdate.id) : null;
  const status = statusUpdate.status ? String(statusUpdate.status) : null;
  if (!messageId || !status) return;
  const existing = await WhatsAppMessage.findOne({ where: { messageId } });
  if (existing) {
    await existing.update({ status });
  }
}
