/**
 * Lines added to the next-day thank-you WhatsApp: the salon's Google review
 * link (salon.googleReviewUrl) and, when the loyalty referral credit is on, a
 * "bring a friend" offer. Each can also be placed by hand with {{review_link}} /
 * {{referral_offer}} in the template; then it isn't added a second time.
 */

export function followupExtraVars(settings: Record<string, unknown> | null | undefined): { review_link: string; referral_offer: string } {
  const url = String((settings?.salon as { googleReviewUrl?: string } | undefined)?.googleReviewUrl ?? "").trim();
  const loyalty = settings?.loyalty as { enabled?: boolean; referralCredit?: number } | undefined;
  const credit = Number(loyalty?.referralCredit) || 0;
  return {
    review_link: url,
    referral_offer: loyalty?.enabled !== false && credit > 0
      ? `🎁 Bring a friend: when they visit, you both get Rs. ${credit.toLocaleString("en-PK")} off — just ask them to mention your name.`
      : "",
  };
}

/** `text` is the filled template; `template` the raw one (to see which extras it already places). */
export function withFollowupExtras(text: string, template: string, settings: Record<string, unknown> | null | undefined): string {
  const v = followupExtraVars(settings);
  const add: string[] = [];
  if (v.review_link && !template.includes("{{review_link}}")) add.push(`⭐ Loved your visit? Please leave us a Google review: ${v.review_link}`);
  if (v.referral_offer && !template.includes("{{referral_offer}}")) add.push(v.referral_offer);
  return add.length ? `${text}\n\n${add.join("\n\n")}` : text;
}
