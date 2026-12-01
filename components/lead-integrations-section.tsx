"use client";

import { Check, Copy, Link2, Plus, RefreshCw, Save, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { saveSettings, settingsStore } from "@/lib/settings-store";
import { LEAD_STAGES } from "@/lib/clinic";

type PipelineStage = { id: string; label: string };
type WebsiteStatus = { configured: boolean; salonId?: string; key: string | null; endpoint: string };
type FacebookStatus = { connected: boolean; pageId: string | null; pageName: string | null; callbackUrl: string | null; leadCount: number; lastLead: string | null };
const inputStyle: CSSProperties = { width: "100%", boxSizing: "border-box", height: 46, padding: "0 13px", borderRadius: 10, border: "1.5px solid #e5e3ef", fontSize: 13, color: "#29293d", outline: "none", background: "#fff" };
const buttonStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, padding: "11px 18px", border: 0, borderRadius: 10, background: "linear-gradient(135deg,#6D28D9,#9333EA)", color: "#fff", fontWeight: 800, cursor: "pointer" };

export default function LeadIntegrationsSection() {
  const savedPipeline = (settingsStore as unknown as { leadPipeline?: { stages?: PipelineStage[] } }).leadPipeline;
  const [website, setWebsite] = useState<WebsiteStatus>({ configured: false, key: null, endpoint: "/api/inbound" });
  const [facebook, setFacebook] = useState<FacebookStatus>({ connected: false, pageId: null, pageName: null, callbackUrl: null, leadCount: 0, lastLead: null });
  const [fbForm, setFbForm] = useState({ appSecret: "", token: "", publicUrl: "", pageId: "" });
  const [pages, setPages] = useState<Array<{ id: string; name: string }>>([]);
  const [stages, setStages] = useState<PipelineStage[]>(() => LEAD_STAGES.map((stage) => ({ id: stage.id, label: savedPipeline?.stages?.find((item) => item.id === stage.id)?.label || stage.label })));
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadStatuses() {
    const [websiteResponse, facebookResponse] = await Promise.all([fetch("/api/integrations/inbound"), fetch("/api/facebook")]);
    if (websiteResponse.ok) setWebsite(await websiteResponse.json() as WebsiteStatus);
    if (facebookResponse.ok) setFacebook(await facebookResponse.json() as FacebookStatus);
  }
  useEffect(() => { void loadStatuses(); }, []);

  async function rotateWebsiteKey() {
    setBusy(true);
    const response = await fetch("/api/integrations/inbound", { method: "POST" });
    const data = await response.json() as WebsiteStatus & { key?: string; error?: string };
    setBusy(false);
    if (!response.ok) return setMessage(data.error || "Could not create the website key.");
    setWebsite({ ...website, configured: true, key: data.key || null });
    setMessage("Website key created. Copy it now; it is only shown once.");
  }

  async function connectFacebook() {
    setBusy(true);
    const response = await fetch("/api/facebook/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fbForm, publicUrl: fbForm.publicUrl || window.location.origin }) });
    const data = await response.json() as { ok?: boolean; pages?: Array<{ id: string; name: string }>; error?: string };
    setBusy(false);
    if (data.pages) { setPages(data.pages); setMessage("Choose the Facebook Page to connect, then connect again."); return; }
    if (!response.ok || !data.ok) return setMessage(data.error || "Facebook connection failed.");
    setPages([]); setMessage("Facebook Lead Ads connected."); await loadStatuses();
  }

  async function disconnectFacebook() {
    setBusy(true);
    await fetch("/api/facebook", { method: "DELETE" });
    setBusy(false); setMessage("Facebook disconnected."); await loadStatuses();
  }

  async function syncFacebookLeads() {
    setBusy(true);
    const response = await fetch("/api/facebook/sync", { method: "POST" });
    const data = await response.json() as { ok?: boolean; imported?: number; error?: string };
    setBusy(false);
    if (!response.ok || !data.ok) return setMessage(data.error || "Facebook lead sync failed.");
    setMessage(data.imported ? `${data.imported} Facebook lead${data.imported === 1 ? "" : "s"} imported.` : "No new Facebook leads found.");
    await loadStatuses();
  }

  async function savePipelineTags() {
    (settingsStore as unknown as { leadPipeline: unknown }).leadPipeline = { stages };
    await saveSettings();
    setMessage("Pipeline tags saved.");
  }

  async function copyWebsiteCode() {
    if (!website.key || !website.salonId) return;
    const code = `<script>async function sendSalonEnquiry(form){const data=Object.fromEntries(new FormData(form));const response=await fetch(${JSON.stringify(website.endpoint)},{method:"POST",headers:{"Content-Type":"application/json","x-api-key":${JSON.stringify(website.key)}},body:JSON.stringify({salonId:${JSON.stringify(website.salonId)},name:data.name,phone:data.phone,email:data.email,notes:data.message||data.notes,source:"Website"})});if(!response.ok)throw new Error("Could not send enquiry");return response.json();}</script>`;
    await navigator.clipboard?.writeText(code);
    setMessage("Website form code copied.");
  }

  return <section style={{ maxWidth: 900 }}>
    <h2 style={{ margin: "0 0 8px", color: "#1d1d2f", fontSize: 20, fontWeight: 900 }}>Lead capture integrations</h2>
    <p style={{ margin: "0 0 24px", color: "#8b88a4", fontSize: 13, lineHeight: 1.6 }}>Connect enquiries from custom websites, WordPress forms, and Facebook Lead Ads. All new enquiries arrive in Leads &amp; Pipeline with source and campaign attribution.</p>
    <div style={{ padding: 24, border: "1px solid #ddd6fe", background: "#faf8ff", borderRadius: 16 }}>
      <h3 style={{ margin: "0 0 6px", color: "#1d1d2f", fontSize: 16, fontWeight: 900 }}>Website enquiries</h3>
      <p style={{ margin: "0 0 18px", color: "#8b88a4", fontSize: 12, lineHeight: 1.5 }}>Generate a salon-specific key. Your website should POST to <code>{website.endpoint}</code> with the key in the <code>x-api-key</code> header.</p>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 340px", padding: "12px 13px", background: "#fff", border: "1.5px solid #e5e3ef", borderRadius: 10, color: "#5f5b78", fontSize: 13 }}>{website.key || (website.configured ? "Key configured (hidden)" : "No key configured")}</div>
        {website.key && <button type="button" onClick={() => { void navigator.clipboard?.writeText(website.key || ""); setMessage("Website key copied."); }} style={{ ...buttonStyle, background: "#fff", color: "#6d28d9", border: "1px solid #ddd6fe" }}><Copy size={14} /> Copy key</button>}
        <button type="button" disabled={busy} onClick={() => void rotateWebsiteKey()} style={buttonStyle}>{website.configured ? <RefreshCw size={14} /> : <Plus size={14} />}{website.configured ? "Rotate key" : "Generate key"}</button>
      </div>
      <small style={{ display: "block", marginTop: 10, color: "#9898b0", lineHeight: 1.5 }}>Your salon ID: <code>{website.salonId || "—"}</code> · Custom sites can use the copied JavaScript code; WordPress forms can POST their fields to the same endpoint.</small>
      {website.key && website.salonId && <button type="button" onClick={() => void copyWebsiteCode()} style={{ ...buttonStyle, marginTop: 14 }}><Copy size={14} /> Copy website form code</button>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 14, marginTop: 18 }}>
        <div style={{ padding: 16, borderRadius: 10, background: "#fff", border: "1px solid #e5e3ef", color: "#6f6b8d", fontSize: 12, lineHeight: 1.6 }}><strong style={{ color: "#29293d", display: "block", marginBottom: 8 }}>Custom-built website — step by step</strong><ol style={{ margin: 0, paddingLeft: 18 }}><li>Click <strong>Generate key</strong> above and copy it.</li><li>Click <strong>Copy website form code</strong>.</li><li>Paste the code into your form submit handler.</li><li>Map your fields to <code>name</code>, <code>phone</code>, <code>email</code>, and <code>message</code>.</li><li>Publish the website and submit a test enquiry.</li><li>Open <strong>Leads &amp; Pipeline → New Lead</strong> to confirm it arrived.</li></ol></div>
        <div style={{ padding: 16, borderRadius: 10, background: "#fff", border: "1px solid #e5e3ef", color: "#6f6b8d", fontSize: 12, lineHeight: 1.6 }}><strong style={{ color: "#29293d", display: "block", marginBottom: 8 }}>WordPress website — step by step</strong><ol style={{ margin: 0, paddingLeft: 18 }}><li>Click <strong>Generate key</strong> above and copy it.</li><li>Open your form plugin’s <strong>Webhook</strong>, <strong>API</strong>, or <strong>After Submit Action</strong> settings.</li><li>Set the POST URL to <code>{website.endpoint}</code>.</li><li>Add header <code>x-api-key: YOUR_WEBSITE_KEY</code>.</li><li>Send salon ID <code>{website.salonId || "shown above"}</code>.</li><li>Map <code>name</code>, <code>phone</code>, <code>email</code>, and <code>message</code>.</li><li>Save, submit a test form, and check <strong>Leads &amp; Pipeline → New Lead</strong>.</li></ol></div>
      </div>
    </div>

    <div style={{ marginTop: 18, padding: 24, border: "1px solid #ddd6fe", background: "#faf8ff", borderRadius: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}><div><h3 style={{ margin: "0 0 6px", color: "#1d1d2f", fontSize: 16, fontWeight: 900 }}>Facebook Lead Ads</h3><p style={{ margin: 0, color: "#8b88a4", fontSize: 12 }}>Connect a Facebook user token, select a Page, and subscribe to leadgen webhooks.</p></div><span style={{ color: facebook.connected ? "#059669" : "#8b88a4", fontWeight: 800, fontSize: 12 }}>{facebook.connected ? <><Check size={14} style={{ verticalAlign: "-2px" }} /> Connected</> : "Not connected"}</span></div>
      {facebook.connected ? <div style={{ marginTop: 18, padding: 14, background: "#fff", borderRadius: 10, border: "1px solid #e5e3ef" }}><strong>{facebook.pageName || facebook.pageId}</strong><div style={{ marginTop: 5, color: "#8b88a4", fontSize: 12 }}>{facebook.leadCount} Facebook leads received{facebook.callbackUrl ? ` · ${facebook.callbackUrl}` : ""}</div><div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}><button type="button" disabled={busy} onClick={() => void syncFacebookLeads()} style={buttonStyle}><RefreshCw size={14} /> Sync existing leads</button><button type="button" disabled={busy} onClick={() => void disconnectFacebook()} style={{ ...buttonStyle, background: "#fff", color: "#dc2626", border: "1px solid #fecaca" }}><Unplug size={14} /> Disconnect</button></div></div> : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14, marginTop: 18 }}><label><span style={{ display: "block", marginBottom: 7, color: "#6f6b8d", fontSize: 11, fontWeight: 800, textTransform: "uppercase" }}>Facebook app secret</span><input type="password" value={fbForm.appSecret} onChange={(e) => setFbForm({ ...fbForm, appSecret: e.target.value })} style={inputStyle} /></label><label><span style={{ display: "block", marginBottom: 7, color: "#6f6b8d", fontSize: 11, fontWeight: 800, textTransform: "uppercase" }}>Graph API access token</span><input type="password" value={fbForm.token} onChange={(e) => setFbForm({ ...fbForm, token: e.target.value })} style={inputStyle} /></label><label><span style={{ display: "block", marginBottom: 7, color: "#6f6b8d", fontSize: 11, fontWeight: 800, textTransform: "uppercase" }}>Public CRM address</span><input value={fbForm.publicUrl} onChange={(e) => setFbForm({ ...fbForm, publicUrl: e.target.value })} placeholder="https://your-crm-domain.com" style={inputStyle} /></label>{pages.length > 0 && <label><span style={{ display: "block", marginBottom: 7, color: "#6f6b8d", fontSize: 11, fontWeight: 800, textTransform: "uppercase" }}>Facebook Page</span><select value={fbForm.pageId} onChange={(e) => setFbForm({ ...fbForm, pageId: e.target.value })} style={inputStyle}><option value="">Choose a Page</option>{pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}</select></label>}<div><button type="button" disabled={busy} onClick={() => void connectFacebook()} style={{ ...buttonStyle, marginTop: 21 }}><Link2 size={14} /> Connect Facebook</button></div></div>}
      <small style={{ display: "block", marginTop: 12, color: "#9898b0" }}>Webhook callback: <code>/api/webhooks/facebook</code>. Tokens are stored server-side and never written by the browser into salon settings.</small>
      <div style={{ marginTop: 16, padding: 16, borderRadius: 10, background: "#fff", border: "1px solid #e5e3ef", color: "#6f6b8d", fontSize: 12, lineHeight: 1.6 }}><strong style={{ color: "#29293d", display: "block", marginBottom: 8 }}>Facebook Lead Ads — step by step</strong><ol style={{ margin: 0, paddingLeft: 18 }}><li>In Meta for Developers, create or open your Facebook app and add the <strong>Webhooks</strong> and <strong>Leads Retrieval</strong> products.</li><li>Make sure the app can access <code>leads_retrieval</code>, <code>pages_show_list</code>, and <code>pages_manage_metadata</code>.</li><li>Use Graph API Explorer to create a user access token with those permissions.</li><li>Copy the token and the app’s <strong>App Secret</strong> into the fields above.</li><li>Enter the public HTTPS address of this CRM, for example <code>https://app.saloncentral.xyz</code>.</li><li>Click <strong>Connect Facebook</strong>. If multiple Pages are available, choose the correct Page and click Connect again.</li><li>Salon Central validates the token, subscribes the app and Page to <code>leadgen</code>, and activates the webhook automatically.</li><li>Create a test Facebook Lead Ad submission, then check <strong>Leads &amp; Pipeline → New Lead</strong> with source and campaign details.</li></ol><div style={{ marginTop: 10, color: "#9898b0" }}>If connection fails, check that the token belongs to a user who manages the Page, the app secret matches, the CRM address is public HTTPS, and all three permissions are granted.</div></div>
    </div>

    <div style={{ marginTop: 18, padding: 24, border: "1px solid #e5e3ef", background: "#fff", borderRadius: 16 }}>
      <h3 style={{ margin: "0 0 6px", color: "#1d1d2f", fontSize: 16, fontWeight: 900 }}>Pipeline tags</h3><p style={{ margin: "0 0 16px", color: "#8b88a4", fontSize: 12 }}>Rename the columns shown in Leads &amp; Pipeline.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>{stages.map((stage) => <label key={stage.id}><span style={{ display: "block", marginBottom: 7, color: "#6f6b8d", fontSize: 11, fontWeight: 800, textTransform: "uppercase" }}>{stage.id}</span><input value={stage.label} onChange={(e) => setStages(stages.map((item) => item.id === stage.id ? { ...item, label: e.target.value } : item))} style={inputStyle} /></label>)}</div>
      <button type="button" onClick={() => void savePipelineTags()} style={{ ...buttonStyle, marginTop: 18 }}><Save size={14} /> Save pipeline tags</button>
    </div>
    {message && <p style={{ color: "#059669", fontSize: 12, fontWeight: 700 }}>{message}</p>}
  </section>;
}
