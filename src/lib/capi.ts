import { createHash } from "node:crypto";
import { env } from "../config/env";

const GRAPH_API = "https://graph.facebook.com/v19.0";

const sha256 = (value: string) => createHash("sha256").update(value.trim().toLowerCase()).digest("hex");

export interface CapiEventInput {
  eventName: string;
  eventId?: string;
  eventSourceUrl?: string;
  userData?: {
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
    city?: string;
    country?: string;
    clientIp?: string;
    clientUserAgent?: string;
    fbp?: string;
    fbc?: string;
  };
  customData?: Record<string, unknown>;
}

/**
 * إرسال حدث لـ Facebook Conversions API (server-side).
 * بيشتغل بس لو FACEBOOK_PIXEL_ID + FACEBOOK_CAPI_TOKEN متظبطين —
 * غير كده بيرجع false من غير ما يرمي خطأ (التتبع مش لازم يكسر الطلب).
 */
export async function sendCapiEvent(input: CapiEventInput): Promise<boolean> {
  const pixelId = env.FACEBOOK_PIXEL_ID;
  const token = env.FACEBOOK_CAPI_TOKEN;
  if (!pixelId || !token) return false;

  const userData: Record<string, unknown> = {};
  const u = input.userData ?? {};
  if (u.email) userData.em = [sha256(u.email)];
  if (u.phone) {
    const digits = u.phone.replace(/\D/g, "");
    userData.ph = [sha256(digits.startsWith("20") ? digits : `20${digits}`)];
  }
  if (u.firstName) userData.fn = [sha256(u.firstName)];
  if (u.lastName) userData.ln = [sha256(u.lastName)];
  if (u.city) userData.ct = [sha256(u.city)];
  if (u.country) userData.country = [sha256(u.country)];
  if (u.clientIp) userData.client_ip_address = u.clientIp;
  if (u.clientUserAgent) userData.client_user_agent = u.clientUserAgent.slice(0, 512);
  if (u.fbp) userData.fbp = u.fbp;
  if (u.fbc) userData.fbc = u.fbc;

  const event: Record<string, unknown> = {
    event_name: input.eventName,
    event_time: Math.floor(Date.now() / 1000),
    action_source: "website",
    user_data: userData,
  };
  if (input.eventId) event.event_id = input.eventId;
  if (input.eventSourceUrl) event.event_source_url = input.eventSourceUrl;
  if (input.customData) event.custom_data = input.customData;

  try {
    const response = await fetch(`${GRAPH_API}/${pixelId}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: [event] }),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
      console.warn("[capi] event failed:", data?.error?.message ?? response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[capi] event error:", error instanceof Error ? error.message : error);
    return false;
  }
}
