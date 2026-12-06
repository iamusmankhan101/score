// Real app screenshots live in /public/guides (client names, phones and amounts blurred).
export type Step = { text: string; shot?: string };
export type Guide = { slug: string; title: string; kicker: string; body: string; hero: string; steps: Step[] };

export const guides: Guide[] = [
  { slug: "dashboard-overview", title: "Dashboard overview", kicker: "Start here", hero: "dashboard", body: "Use the dashboard to see today’s bookings, revenue, active clients, and alerts in one place.", steps: [
    { text: "Sign in and pick a section (Men’s, Women’s, or All Sections) from the bar at the top.", shot: "dashboard" },
    { text: "Review today’s revenue, bookings, staff status, and top clients." },
    { text: "Use the sidebar to open Calendar, Clients, POS, Revenue, or WhatsApp.", shot: "calendar-week" },
    { text: "Tap Notifications to see anything that needs your attention." },
  ] },
  { slug: "appointment-scheduling", title: "Appointment scheduling", kicker: "Calendar", hero: "calendar-week", body: "Create, confirm, move, and complete appointments without double-booking staff.", steps: [
    { text: "Open Calendar and switch between Day and Week view.", shot: "calendar-week" },
    { text: "Open Appointments → New Appointment and choose the client, stylist, and services.", shot: "new-appointment" },
    { text: "Save it — the client gets a WhatsApp confirmation automatically." },
    { text: "Track every booking in Appointments and tap Checkout when the visit is done.", shot: "appointments" },
  ] },
  { slug: "point-of-sale", title: "Point of Sale", kicker: "Checkout", hero: "pos-cart", body: "Turn a completed service into an invoice and record cash, card, JazzCash, EasyPaisa, Raast, or bank payments.", steps: [
    { text: "Open POS and pick a recent client, a walk-in, or add a new client.", shot: "pos" },
    { text: "Tap services or products to add them to the cart, then add discounts and staff.", shot: "pos-cart" },
    { text: "Choose the payment method and complete checkout." },
    { text: "Find every receipt later under Invoices.", shot: "invoices-list" },
  ] },
  { slug: "leads-and-pipeline", title: "Leads & Pipeline", kicker: "New enquiries", hero: "leads", body: "Capture enquiries from Facebook Lead Ads, custom websites, and WordPress forms in one follow-up pipeline.", steps: [
    { text: "Open Account → Lead Integrations and generate a website key.", shot: "lead-integrations" },
    { text: "For a custom site, copy the form code; for WordPress, use a webhook form action." },
    { text: "Connect Facebook Lead Ads from the same page." },
    { text: "Open Leads & Pipeline to move enquiries from New Lead to Treatment.", shot: "leads" },
  ] },
  { slug: "online-booking", title: "Online booking", kicker: "Your website", hero: "online-booking", body: "Give clients a branded booking page they can open from Instagram, WhatsApp, Google Maps, Facebook, or your own website.", steps: [
    { text: "Click Online Booking in the sidebar to open your salon’s booking page." },
    { text: "Clients choose services and a stylist, then a date and time.", shot: "online-booking" },
    { text: "They enter their details and the booking lands in your calendar." },
    { text: "Share the page link on Instagram, WhatsApp, Google Maps, or your website." },
  ] },
  { slug: "whatsapp-reminders", title: "WhatsApp reminders", kicker: "Retention", hero: "whatsapp", body: "Automate confirmations, reminders, birthday messages, follow-ups, promotions, and win-back messages.", steps: [
    { text: "Open Account → WhatsApp and check your salon number is connected.", shot: "whatsapp-settings" },
    { text: "Turn on the automatic messages you want: reminders, confirmations, follow-ups, birthdays." },
    { text: "Optionally pick a WhatsApp group to receive each new online booking." },
    { text: "Open WhatsApp in the sidebar to see sent, failed, and queued messages.", shot: "whatsapp" },
  ] },
  { slug: "client-management", title: "Client management", kicker: "CRM", hero: "clients", body: "Keep contact details, visit history, preferences, invoices, notes, and treatment records together.", steps: [
    { text: "Open Clients and search by name, phone, or email.", shot: "clients" },
    { text: "Add a client, or import your existing list from Excel." },
    { text: "Tap View to see visits, total spend, loyalty points, and contact info.", shot: "client-profile" },
    { text: "Open Full Profile for notes, photos, and the complete timeline before the next visit." },
  ] },
  { slug: "invoicing", title: "Invoicing", kicker: "Payments", hero: "invoices", body: "Create professional invoices, track paid and unpaid balances, and export or send receipts.", steps: [
    { text: "Open Invoices to see revenue collected, outstanding balances, and discounts.", shot: "invoices" },
    { text: "Filter by Paid, Advance, or Unpaid, or search by client or invoice number." },
    { text: "Open an invoice to print, download, or send it." },
    { text: "Follow up on unpaid balances from the list.", shot: "invoices-list" },
  ] },
  { slug: "revenue-management", title: "Revenue management", kicker: "Reports", hero: "revenue", body: "See revenue by date, service, staff member, payment method, and source so decisions are based on real numbers.", steps: [
    { text: "Open Revenue and choose Today, 7 Days, Month, 1 Year, or a custom range.", shot: "revenue" },
    { text: "Check the daily report for each sale, staff member, and payment method." },
    { text: "Switch to Net Profit or Ledger to compare income and expenses." },
    { text: "Tap Export PDF to share or archive the report." },
  ] },
  { slug: "staff-management", title: "Staff management", kicker: "Team", hero: "staff", body: "Manage staff profiles, roles, services, access, availability, appointments, and performance.", steps: [
    { text: "Open Staff to see every team member with their role and services.", shot: "staff" },
    { text: "Tap Add Staff and set the role, services, and commission or salary." },
    { text: "Filter by Men’s or Women’s section." },
    { text: "Open a staff card to see their appointments and revenue." },
  ] },
  { slug: "inventory", title: "Inventory", kicker: "Stock", hero: "inventory", body: "Track retail and treatment products, suppliers, stock movements, and low-stock alerts.", steps: [
    { text: "Open Inventory to see total items, stock value, and low-stock alerts.", shot: "inventory" },
    { text: "Tap Add Item and enter cost, quantity, minimum stock, and supplier." },
    { text: "Record restocks and products used on clients." },
    { text: "Sell retail products in POS so stock updates automatically." },
  ] },
  { slug: "payroll-and-payouts", title: "Payroll & payouts", kicker: "Staff pay", hero: "payouts", body: "Calculate commission, salary, incentives, fines, and extra pay with a clear payout history.", steps: [
    { text: "Open Payouts to see pending payouts and what each staff member has earned.", shot: "payouts" },
    { text: "Add fines or extra pay from Fines & extra pay." },
    { text: "Tap Process Payout to pay a staff member." },
    { text: "Check Payout history for every past payment." },
  ] },
  { slug: "loyalty-points", title: "Loyalty points", kicker: "Repeat visits", hero: "loyalty", body: "Reward clients automatically and turn visits into repeat bookings with points, tiers, and redeemable rewards.", steps: [
    { text: "Open Loyalty Program and print or share your salon’s QR code.", shot: "loyalty" },
    { text: "Clients scan it and claim their digital loyalty card with their phone number." },
    { text: "Points are added automatically after each POS payment." },
    { text: "Use the leaderboard and tiers (Bronze to Platinum) to reward your best clients." },
  ] },
  { slug: "virtual-try-on", title: "Virtual try-on", kicker: "Coming soon · Premium", hero: "try-on", body: "AI hair colour and hairstyle previews so clients can see a look before they book. Now in development for Salon Central Premium.", steps: [
    { text: "Open Virtual Try-On from the sidebar to see what’s included.", shot: "try-on" },
    { text: "Join the early-access list from that page to get it first." },
  ] },
];

export const shotSrc = (name: string) => `/guides/${name}.jpg`;
