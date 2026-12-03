import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { addDays, BILLING_CYCLE_DAYS, getBilledFrom, resolveBankDetailsForUser, type BillingInvoice, type BillingUser } from "@/lib/billing-db";
import { isLifetimeTerm, termLabel } from "@/lib/billing-constants";

/** PDF of a Salon Central subscription invoice, attached to the billing email and WhatsApp. */

const s = StyleSheet.create({
  page: { padding: 48, fontFamily: "Helvetica", fontSize: 9, color: "#111111" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 32 },
  brand: { fontSize: 18, fontFamily: "Helvetica-Bold", color: "#672cc6", marginBottom: 6 },
  line: { fontSize: 9, color: "#555555", marginBottom: 3 },
  title: { fontSize: 22, fontFamily: "Helvetica-Bold", textAlign: "right" },
  status: { fontSize: 9, fontFamily: "Helvetica-Bold", textAlign: "right", marginTop: 6 },
  grid: { flexDirection: "row", justifyContent: "space-between", marginBottom: 28 },
  col: { width: "47%" },
  label: { fontSize: 9, fontFamily: "Helvetica-Bold", textTransform: "uppercase", marginBottom: 8 },
  name: { fontSize: 10, fontFamily: "Helvetica-Bold", marginBottom: 4 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  muted: { fontSize: 9, color: "#555555" },
  bold: { fontSize: 9, fontFamily: "Helvetica-Bold" },
  tableHead: { flexDirection: "row", backgroundColor: "#f0f0f0", borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#cccccc", padding: 8 },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#e8e8e8", padding: 8 },
  desc: { width: "70%" },
  amt: { width: "30%", textAlign: "right" },
  total: { flexDirection: "row", justifyContent: "space-between", marginLeft: "auto", width: "48%", paddingVertical: 8, borderTopWidth: 2, borderTopColor: "#111111", marginTop: 12 },
  totalText: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  bank: { marginTop: 32, padding: 14, backgroundColor: "#f6f2fd", borderRadius: 6 },
  footer: { position: "absolute", bottom: 40, left: 48, right: 48, borderTopWidth: 1, borderTopColor: "#e0e0e0", paddingTop: 12, flexDirection: "row", justifyContent: "space-between" },
});

const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;
const date = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function generateBillingInvoicePdf(user: BillingUser, inv: BillingInvoice): Promise<Buffer> {
  const [from, bank] = await Promise.all([getBilledFrom(), resolveBankDetailsForUser(user)]);
  const term = Math.max(1, user.billingTermMonths);
  const period = isLifetimeTerm(term)
    ? `Lifetime access from ${date(inv.periodStart)}`
    : `${date(inv.periodStart)} – ${date(addDays(inv.periodStart, term * BILLING_CYCLE_DAYS))}`;
  const statusColor = inv.status === "paid" ? "#059669" : inv.status === "overdue" ? "#dc2626" : "#b45309";

  return renderToBuffer(
    <Document title={`Invoice ${inv.number}`}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.brand}>{from.name}</Text>
            {[from.tagline, from.address, from.phone, from.email].filter(Boolean).map((l) => <Text key={l} style={s.line}>{l}</Text>)}
          </View>
          <View>
            <Text style={s.title}>INVOICE</Text>
            <Text style={[s.status, { color: statusColor }]}>{inv.status.toUpperCase()}</Text>
          </View>
        </View>

        <View style={s.grid}>
          <View style={s.col}>
            <Text style={s.label}>Bill to</Text>
            <Text style={s.name}>{user.salonName || user.ownerName}</Text>
            {[user.ownerName, user.email, user.phone].filter(Boolean).map((l) => <Text key={l} style={s.line}>{l}</Text>)}
          </View>
          <View style={s.col}>
            {[["Invoice no.", inv.number], ["Issued", date(inv.issuedDate)], ["Due date", date(inv.dueDate)], ...(inv.paidDate ? [["Paid on", date(inv.paidDate)]] : [])].map(([k, v]) => (
              <View key={k} style={s.metaRow}><Text style={s.muted}>{k}</Text><Text style={s.bold}>{v}</Text></View>
            ))}
          </View>
        </View>

        <View style={s.tableHead}><Text style={[s.desc, s.bold]}>DESCRIPTION</Text><Text style={[s.amt, s.bold]}>AMOUNT</Text></View>
        <View style={s.row}>
          <View style={s.desc}>
            <Text style={s.bold}>{user.planName} Plan — {termLabel(term)}</Text>
            <Text style={[s.muted, { marginTop: 3 }]}>{period}</Text>
          </View>
          <Text style={[s.amt, s.bold]}>{pkr(inv.amount)}</Text>
        </View>
        <View style={s.total}><Text style={s.totalText}>Total due</Text><Text style={s.totalText}>{pkr(inv.amount)}</Text></View>

        {inv.status !== "paid" && (
          <View style={s.bank}>
            <Text style={s.label}>Pay by bank transfer</Text>
            {[["Bank", bank.bankName], ["Account title", bank.title], ["Account no.", bank.accountNumber], ["IBAN", bank.iban]].filter(([, v]) => v).map(([k, v]) => (
              <View key={k} style={s.metaRow}><Text style={s.muted}>{k}</Text><Text style={s.bold}>{v}</Text></View>
            ))}
            <Text style={[s.muted, { marginTop: 8 }]}>After paying, upload the payment screenshot in Salon Central &gt; Billing.</Text>
          </View>
        )}

        <View style={s.footer} fixed>
          <Text style={s.muted}>Thank you for choosing {from.name}!</Text>
          <Text style={s.muted}>saloncentral.xyz</Text>
        </View>
      </Page>
    </Document>,
  );
}
