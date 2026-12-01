import Link from "next/link";
import Image from "next/image";
import DashboardMockup from "../../components/DashboardMockup";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import { pageMetadata, webPageJsonLd } from "../../lib/seo";
import styles from "./guides.module.css";

export const metadata = pageMetadata({
  title: "Salon Central How-to Guides",
  description: "Step-by-step guides for Salon Central: bookings, POS, leads, website forms, Facebook Lead Ads, staff, inventory, payroll, loyalty, and reports.",
  path: "/guides",
});

const guides = [
  { title: "Dashboard overview", kicker: "Start here", body: "Use the dashboard to see today’s bookings, revenue, active clients, and alerts in one place.", steps: ["Sign in and choose your salon section.", "Review today’s bookings and pending actions.", "Use the sidebar to open Calendar, Clients, POS, Revenue, or WhatsApp.", "Switch locations or sections when your account has more than one."], visual: "dashboard" },
  { title: "Appointment scheduling", kicker: "Calendar", body: "Create, confirm, move, and complete appointments without double-booking staff.", steps: ["Open Calendar and choose the date.", "Tap an open time slot and select the client, service, and staff member.", "Confirm the appointment and send the client the reminder.", "Update the status after the visit so revenue and follow-ups stay accurate."], visual: "calendar" },
  { title: "Point of Sale", kicker: "Checkout", body: "Turn a completed service into an invoice and record cash, card, JazzCash, EasyPaisa, Raast, or bank payments.", steps: ["Open POS and select the client or walk-in customer.", "Add services, products, discounts, and the responsible staff member.", "Choose the payment method and complete checkout.", "Send or print the invoice and receipt."], visual: "dashboard" },
  { title: "Leads & Pipeline", kicker: "New enquiries", body: "Capture enquiries from Facebook Lead Ads, custom websites, and WordPress forms in one follow-up pipeline.", steps: ["Open Account → Lead Integrations and generate a website key.", "For a custom site, copy the form code; for WordPress, use a webhook form action.", "Connect Facebook with a Meta app secret, access token, public HTTPS URL, and Page.", "Review new leads, move them through the pipeline, and track campaign source and revenue."], visual: "leads" },
  { title: "Online booking", kicker: "Your website", body: "Give clients a branded booking page they can open from Instagram, WhatsApp, Google Maps, Facebook, or your own website.", steps: ["Open Account → Online Booking Link.", "Choose the services, staff availability, and booking rules.", "Copy the booking link or embed code.", "Add it to your website, social profile, or WordPress page and test a booking."], visual: "calendar" },
  { title: "WhatsApp reminders", kicker: "Retention", body: "Automate confirmations, reminders, birthday messages, follow-ups, promotions, and win-back messages.", steps: ["Open Account → WhatsApp and connect your provider.", "Choose the message templates and timing.", "Enable the automations you want for bookings, birthdays, or follow-ups.", "Review delivery status from Messages and adjust templates when needed."], visual: "messages" },
  { title: "Client management", kicker: "CRM", body: "Keep contact details, visit history, preferences, invoices, notes, and treatment records together.", steps: ["Open Clients and search by name or phone.", "Create a client or import your existing client list.", "Add preferences, notes, formulas, documents, or before-and-after photos.", "Open the timeline before the next visit to give a more personal service."], visual: "clients" },
  { title: "Invoicing", kicker: "Payments", body: "Create professional invoices, track paid and unpaid balances, and export or send receipts.", steps: ["Open Invoices or create an invoice from POS.", "Check the client, services, taxes, discounts, and payment status.", "Save, print, download, or send the invoice.", "Use the invoice list to follow up on unpaid balances."], visual: "dashboard" },
  { title: "Revenue management", kicker: "Reports", body: "See revenue by date, service, staff member, payment method, and source so decisions are based on real numbers.", steps: ["Open Revenue and select the reporting period.", "Filter by location, staff, service, or payment method.", "Compare income, expenses, and net cash flow.", "Export the report when you need to share or archive it."], visual: "revenue" },
  { title: "Staff management", kicker: "Team", body: "Manage staff profiles, roles, services, access, availability, appointments, and performance.", steps: ["Open Staff and add each team member.", "Assign a role, services, commission or salary rules, and active status.", "Set availability and connect staff to calendar appointments.", "Review each staff member’s appointments, revenue, and payout details."], visual: "staff" },
  { title: "Inventory", kicker: "Stock", body: "Track retail and treatment products, suppliers, stock movements, and low-stock alerts.", steps: ["Open Inventory and add products with cost, price, quantity, and supplier.", "Record purchases, adjustments, and stock transfers.", "Use the low-stock view to reorder before products run out.", "Connect products to POS sales so quantities update automatically."], visual: "inventory" },
  { title: "Payroll & payouts", kicker: "Staff pay", body: "Calculate commission, salary, incentives, fines, and extra pay with a clear payout history.", steps: ["Open Payouts and choose the period.", "Review each staff member’s services, revenue, commission, and incentives.", "Add approved fines or extra-pay items when needed.", "Mark the payout paid and keep the record for your accounts."], visual: "payroll" },
  { title: "Loyalty points", kicker: "Repeat visits", body: "Reward clients automatically and turn visits into repeat bookings with points, tiers, and redeemable rewards.", steps: ["Open Loyalty and choose the points rule.", "Create rewards, tiers, and redemption conditions.", "Let POS award points after eligible payments.", "Check each client’s balance and redeem rewards at checkout."], visual: "loyalty" },
  { title: "Virtual try-on", kicker: "Conversion", body: "Help clients preview hairstyles and colours before they book or approve a service.", steps: ["Open Virtual Try-On and upload or capture a client photo.", "Choose a hairstyle, colour, or look to preview.", "Compare the result with the original image.", "Save the result to the client profile or use it during consultation."], visual: "tryon" },
];

function Visual({ kind }: { kind: string }) {
  if (kind === "calendar") return <Image src="/calendar-hero.png" alt="Salon Central calendar and online booking preview" width={2856} height={1610} className={styles.asset} />;
  if (kind === "dashboard") return <DashboardMockup />;
  const titles: Record<string, string> = { leads: "Leads & Pipeline", messages: "WhatsApp Automations", clients: "Client profiles", revenue: "Revenue overview", staff: "Team performance", inventory: "Inventory", payroll: "Payouts", loyalty: "Loyalty rewards", tryon: "Virtual Try-On" };
  return <div className={`${styles.appShot} ${styles[kind]}`}><div className={styles.shotTop}><span>Salon Central</span><span>● Live</span></div><div className={styles.shotTitle}>{titles[kind] || "Salon Central"}</div><div className={styles.shotRows}><i /><i /><i /><i /></div><div className={styles.shotChart}><b /><b /><b /><b /><b /></div></div>;
}

function StepScreenshot({ kind, index, title }: { kind: string; index: number; title: string }) {
  const screenTitles: Record<string, string> = { dashboard: "Dashboard", calendar: "Calendar", leads: "Leads & Pipeline", messages: "WhatsApp", clients: "Clients", revenue: "Revenue", staff: "Staff", inventory: "Inventory", payroll: "Payouts", loyalty: "Loyalty", tryon: "Virtual Try-On" };
  return <div className={styles.stepScreenshot} role="img" aria-label={`Screenshot for step ${index + 1}: ${title}`}>
    <div className={styles.browserBar}><i /><i /><i /><span>app.saloncentral.pk</span></div>
    <div className={styles.screenBody}><aside><b>Salon<br />Central</b><small>Dashboard</small><small className={styles.activeNav}>{screenTitles[kind] || "Salon Central"}</small><small>Clients</small><small>Reports</small></aside><div className={styles.screenPanel}><div className={styles.screenHeader}><strong>{screenTitles[kind] || "Salon Central"}</strong><em>Step {index + 1}</em></div><p>{title}</p><div className={styles.screenLines}><i /><i /><i /></div><div className={styles.screenButton}>Continue →</div></div></div>
  </div>;
}

export default function GuidesPage() {
  const schema = webPageJsonLd({ name: "Salon Central How-to Guides", description: "Step-by-step guides for every Salon Central feature.", path: "/guides" });
  return <><Navbar /><main className={styles.page}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
    <header className={styles.hero}>
      <div><p className={styles.eyebrow}>SALON CENTRAL ACADEMY</p><h1>How to run your salon<br /><em>one feature at a time.</em></h1><p className={styles.heroText}>Practical guides for bookings, payments, leads, staff, inventory, payroll, loyalty, and every workflow inside Salon Central.</p><Link href="/#features" className={styles.backLink}>Explore all features →</Link></div>
      <div className={styles.videoCard}><video controls preload="metadata" poster="/og-image.jpg" className={styles.video}><source src="/salon central demo.mp4" type="video/mp4" />Your browser does not support video playback.</video><span>Watch the product tour</span></div>
    </header>
    <section className={styles.guideGrid} aria-label="Feature how-to guides">{guides.map((guide, index) => <article className={styles.guide} key={guide.title}><div className={styles.guideVisual}><span className={styles.number}>{String(index + 1).padStart(2, "0")}</span><Visual kind={guide.visual} /></div><div className={styles.guideContent}><p className={styles.kicker}>{guide.kicker}</p><h2>{guide.title}</h2><p className={styles.body}>{guide.body}</p><details open><summary>Step-by-step guide</summary><ol className={styles.stepList}>{guide.steps.map((step, stepIndex) => <li className={styles.step} key={step}><div className={styles.stepCopy}><span className={styles.stepNumber}>{String(stepIndex + 1).padStart(2, "0")}</span><p>{step}</p></div><StepScreenshot kind={guide.visual} index={stepIndex} title={step} /></li>)}</ol></details></div></article>)}</section>
    <section className={styles.bottomCta}><p className={styles.eyebrow}>READY TO TRY IT?</p><h2>See your salon workflow in action.</h2><Link href="/#demo" className={styles.cta}>Book a free demo →</Link></section>
  </main><Footer /></>;
}
