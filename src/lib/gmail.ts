import { env } from "../config/env";
import { EmailMessage, GmailAccount, type Customer, type Order } from "../db/models";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
].join(" ");

export function gmailConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function gmailRedirectUri(requestHost?: { protocol: string; host: string }): string {
  // نشتق الـ redirect من الـ host الفعلي للطلب عشان يشتغل محلياً وعلى الإنتاج
  if (requestHost?.host && !/localhost|127\.0\.0\.1/.test(requestHost.host)) {
    return `${requestHost.protocol}://${requestHost.host}${env.API_PREFIX}/gmail/callback`;
  }
  return `${env.API_BASE_URL}${env.API_PREFIX}/gmail/callback`;
}

export function buildAuthUrl(redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeCode(code: string, redirectUri: string): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
}> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "فشل تبادل كود التفويض");
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresIn: data.expires_in ?? 3600,
  };
}

async function refreshAccessToken(account: GmailAccount): Promise<string> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: account.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error || "فشل تجديد توكن Gmail");
  }
  const expiresAt = new Date(Date.now() + (data.expires_in ?? 3600) * 1000);
  await account.update({ accessToken: data.access_token, accessTokenExpiresAt: expiresAt });
  return data.access_token;
}

/** يرجع access token صالح — يجدد تلقائياً لو انتهت صلاحيته */
export async function getAccessToken(): Promise<{ token: string; account: GmailAccount } | null> {
  const account = await GmailAccount.findOne({ order: [["id", "ASC"]] });
  if (!account) return null;
  const valid =
    account.accessToken &&
    account.accessTokenExpiresAt &&
    account.accessTokenExpiresAt.getTime() > Date.now() + 60_000;
  if (valid) return { token: account.accessToken!, account };
  const token = await refreshAccessToken(account);
  return { token, account };
}

function encodeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** base64 قياسي (مش url-safe) مع فواصل أسطر — مطلوب لـ Content-Transfer-Encoding: base64 */
function base64Standard(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/(.{76})/g, "$1\r\n");
}

/** يبني رسالة RFC822 خام */
function buildRawMessage(opts: { to: string; subject: string; html: string; from?: string }): string {
  const from = opts.from ?? "";
  const headers = [
    `To: ${opts.to}`,
    `Subject: ${encodeHeader(opts.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    ...(from ? [`From: ${from}`] : []),
  ];
  const body = base64Standard(opts.html);
  return base64Url(`${headers.join("\r\n")}\r\n\r\n${body}`);
}

export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ id: string }> {
  const auth = await getAccessToken();
  if (!auth) throw new Error("حساب Gmail غير مربوط — اربطه من لوحة التحكم أولاً");

  const raw = buildRawMessage({ ...opts });
  const res = await fetch(`${GMAIL_API}/messages/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
  });
  const data = (await res.json()) as { id?: string; error?: { message?: string } };
  if (!res.ok || !data.id) {
    throw new Error(data.error?.message || "فشل إرسال الإيميل");
  }
  return { id: data.id };
}

const STORE_NAME = "جاليري ELFISHAWY";
const STORE_PHONE = "01103780700";
const STORE_URL = () => {
  // أول origin مش localhost — روابط اللوجو/التتبع لازم تكون عامة
  const publicOrigin = env.corsOrigins.find((o) => !/localhost|127\.0\.0\.1/.test(o));
  return publicOrigin ?? "https://gallery-ELFISHAWY.al-brisha.com";
};
const LOGO_URL = () => `${STORE_URL()}/logo.jpeg`;

const moneyAr = (value: number) => `${Number(value).toLocaleString("ar-EG")} ج.م`;

type OrderMailItem = { name: string; quantity: number; unitPrice: number; lineTotal: number };

function orderItemsHtml(items: OrderMailItem[]): string {
  if (items.length === 0) return "";
  const rows = items
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #2a2a33">${item.name}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #2a2a33;text-align:center">${item.quantity}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #2a2a33;text-align:left">${moneyAr(item.unitPrice)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #2a2a33;text-align:left">${moneyAr(item.lineTotal)}</td>
      </tr>`,
    )
    .join("");
  return `
    <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:14px">
      <thead>
        <tr style="background:#1c1c24;color:#d4af37">
          <th style="padding:8px 12px;text-align:right">المنتج</th>
          <th style="padding:8px 12px;text-align:center">الكمية</th>
          <th style="padding:8px 12px;text-align:left">السعر</th>
          <th style="padding:8px 12px;text-align:left">الإجمالي</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function orderTotalsHtml(order: Order, invoiceTotal?: number): string {
  return `
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px">
      <tr><td style="padding:4px 0;color:#a1a1aa">الإجمالي الفرعي</td><td style="text-align:left">${moneyAr(Number(order.subtotal))}</td></tr>
      ${Number(order.discount) > 0 ? `<tr><td style="padding:4px 0;color:#a1a1aa">الخصم</td><td style="text-align:left;color:#4ade80">-${moneyAr(Number(order.discount))}</td></tr>` : ""}
      <tr><td style="padding:4px 0;color:#a1a1aa">الشحن</td><td style="text-align:left">${moneyAr(Number(order.shipping))}</td></tr>
      <tr><td style="padding:8px 0;font-weight:bold;color:#d4af37;font-size:17px">الإجمالي</td><td style="text-align:left;font-weight:bold;color:#d4af37;font-size:17px">${moneyAr(Number(order.total))}</td></tr>
    </table>`;
}

function emailShell(title: string, body: string): string {
  return `
    <div dir="rtl" style="font-family:Arial,Tahoma,sans-serif;max-width:600px;margin:auto;background:#14141b;color:#f5f5f5;border-radius:16px;overflow:hidden;border:1px solid #2a2a33">
      <div style="background:linear-gradient(135deg,#1c1c26,#14141b);padding:24px;text-align:center;border-bottom:2px solid #d4af37">
        <img src="${LOGO_URL()}" alt="${STORE_NAME}" style="max-width:140px;max-height:70px;border-radius:12px" />
        <h1 style="color:#d4af37;margin:12px 0 0;font-size:20px">${STORE_NAME}</h1>
      </div>
      <div style="padding:24px">${body}</div>
      <div style="padding:16px 24px;background:#101014;text-align:center;font-size:12px;color:#71717a;border-top:1px solid #2a2a33">
        ${STORE_NAME} · واتساب ${STORE_PHONE} · <a href="${STORE_URL()}" style="color:#d4af37">${STORE_URL().replace("https://", "")}</a>
      </div>
    </div>`;
}

/** إيميل تأكيد استلام الطلب — يتبعت أول ما العميل يكمّل الشراء */
export async function notifyOrderConfirmation(
  order: Order,
  customer: Customer,
  items: OrderMailItem[],
  invoiceReference?: string,
): Promise<void> {
  try {
    const account = await GmailAccount.findOne({ order: [["id", "ASC"]] });
    if (!account?.refreshToken || !customer.email) return;

    const body = `
      <h2 style="margin:0 0 8px;color:#d4af37">تم استلام طلبك بنجاح 🎉</h2>
      <p>مرحباً ${customer.name}، شكراً لثقتك بنا. استلمنا طلبك وسيتم تجهيزه في أقرب وقت.</p>
      <p style="background:#1c1c24;border-radius:10px;padding:12px 16px">
        رقم الطلب: <strong style="color:#d4af37;font-size:18px">#${order.reference}</strong><br/>
        رقم التتبع: <strong>${order.tracking ?? "—"}</strong>
        ${invoiceReference ? `<br/>رقم الفاتورة: <strong>${invoiceReference}</strong>` : ""}
      </p>
      ${orderItemsHtml(items)}
      ${orderTotalsHtml(order)}
      <p style="color:#a1a1aa;font-size:13px;margin-top:20px">
        📍 التوصيل: ${customer.city}${customer.address ? ` — ${customer.address}` : ""}<br/>
        تتبع طلبك من <a href="${STORE_URL()}/track/${order.reference}" style="color:#d4af37">صفحة تتبع الطلب</a>
      </p>`;

      
    const result = await sendEmail({
      to: customer.email,
      subject: `تم استلام طلبك ${order.reference} — ${STORE_NAME}`,
      html: emailShell("تأكيد الطلب", body),
    });
    console.log(`[gmail] order ${order.reference} confirmation sent to ${customer.email} (msg ${result.id})`);
  } catch (error) {
    console.error(`[gmail] failed to send order ${order.reference} confirmation:`, error);
  }
}

/** يبعت إيميل تحديث حالة الطلب للعميل — لا يرمي أخطاء (fire & forget) */
export async function notifyOrderStatus(order: Order, customer: Customer | null, statusLabel: string): Promise<void> {
  try {
    if (!customer?.email) return;
    const account = await GmailAccount.findOne({ order: [["id", "ASC"]] });
    if (!account?.refreshToken) return; // Gmail مش مربوط — نتخطى بهدوء

    const subject = `تحديث طلبك ${order.reference} — ${statusLabel}`;
    const body = `
      <h2 style="margin:0 0 8px;color:#d4af37">تحديث حالة طلبك</h2>
      <p>مرحباً ${customer.name}،</p>
      <p>تم تحديث حالة طلبك <strong>#${order.reference}</strong> إلى:</p>
      <p style="font-size:20px;font-weight:bold;color:#d4af37;background:#1c1c24;border-radius:10px;padding:12px;text-align:center">${statusLabel}</p>
      <p>الإجمالي: <strong>${moneyAr(Number(order.total))}</strong></p>
      <p style="color:#a1a1aa;font-size:13px;margin-top:20px">
        يمكنك متابعة طلبك من <a href="${STORE_URL()}/track/${order.reference}" style="color:#d4af37">صفحة تتبع الطلب</a>.
        لأي استفسار راسلنا على واتساب ${STORE_PHONE}.
      </p>`;

    const result = await sendEmail({
      to: customer.email,
      subject,
      html: emailShell("تحديث الطلب", body),
    });
    console.log(`[gmail] order ${order.reference} update sent to ${customer.email} (msg ${result.id})`);
  } catch (error) {
    // الإيميل مش حرج — لكن نسجّل السبب في اللوج عشان نقدر نشخّص
    console.error(`[gmail] failed to send order ${order.reference} update:`, error);
  }
}

/** يزامن آخر الإيميلات الواردة والصادرة ويخزنها في email_messages */
export async function syncInbox(limit = 25): Promise<number> {
  const auth = await getAccessToken();
  if (!auth) return 0;

  const refs: Array<{ id: string; direction: "inbox" | "sent" }> = [];
  for (const [label, direction] of [
    ["INBOX", "inbox"],
    ["SENT", "sent"],
  ] as const) {
    const listRes = await fetch(`${GMAIL_API}/messages?maxResults=${limit}&labelIds=${label}`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    const list = (await listRes.json()) as { messages?: Array<{ id: string }> };
    for (const m of list.messages ?? []) refs.push({ id: m.id, direction });
  }

  let imported = 0;
  for (const ref of refs) {
    const msgRes = await fetch(
      `${GMAIL_API}/messages/${ref.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    if (!msgRes.ok) continue;
    const msg = (await msgRes.json()) as {
      id: string;
      threadId: string;
      snippet?: string;
      internalDate?: string;
      payload?: { headers?: Array<{ name: string; value: string }> };
    };
    const headers = msg.payload?.headers ?? [];
    const header = (name: string) =>
      headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

    const fromRaw = header("From");
    const fromMatch = fromRaw.match(/^(.*)<([^>]+)>$/) ?? [null, fromRaw.trim(), fromRaw.trim()];
    const fromName = (fromMatch[1] ?? "").replace(/^"|"$/g, "").trim();
    const fromEmail = (fromMatch[2] ?? "").trim();
    const toRaw = header("To");
    const toMatch = toRaw.match(/<([^>]+)>/) ?? [null, toRaw.trim()];
    const toEmail = (toMatch[1] ?? "").trim();
    const subject = header("Subject") || "(بدون عنوان)";
    const internalDate = msg.internalDate ? new Date(Number(msg.internalDate)) : new Date();

    const [, created] = await EmailMessage.findOrCreate({
      where: { gmailId: msg.id },
      defaults: {
        gmailId: msg.id,
        threadId: msg.threadId ?? null,
        fromName,
        fromEmail,
        toEmail,
        subject,
        snippet: msg.snippet ?? "",
        direction: ref.direction,
        // الصادر يعتبر مقروء تلقائياً — مش محتاجين تتبع قراءته
        isRead: ref.direction === "sent",
        receivedAt: internalDate,
      },
    });
    if (created) imported += 1;
  }
  return imported;
}
