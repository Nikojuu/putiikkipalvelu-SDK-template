import {
  calculateCartWithCampaigns,
  calculateDiscountAmount,
  getDiscountRemovalMessage,
  type AppliedDiscount,
  type Campaign,
  type CartItem,
  type CartValidationResponse,
} from "@putiikkipalvelu/storefront-sdk";

/**
 * Goods total in cents, as the cart shows it and checkout charges it.
 * Campaigns take priority: checkout drops the code when one applies.
 */
export function getGoodsTotal(
  items: CartItem[],
  campaigns: Campaign[],
  discount: AppliedDiscount | null
): number {
  const { cartTotal, totalSavings } = calculateCartWithCampaigns(
    items,
    campaigns
  );
  return discount && totalSavings === 0
    ? cartTotal - calculateDiscountAmount(cartTotal, discount)
    : cartTotal;
}

/** What changed in the cart, for the customer */
export function getCartChangeMessage(
  changes: CartValidationResponse["changes"]
): string {
  const messages: string[] = [];
  if (changes.removedItems > 0) {
    messages.push(
      `${changes.removedItems} tuotetta poistettiin (loppu varastosta tai poistettu)`
    );
  }
  if (changes.quantityAdjusted > 0) {
    messages.push(
      `${changes.quantityAdjusted} tuotteen määrää vähennettiin varastotilanteen mukaan`
    );
  }
  if (changes.priceChanged > 0) {
    messages.push(`${changes.priceChanged} tuotteen hinta päivitettiin`);
  }
  if (changes.ticketSalesWindowRemoved > 0) {
    messages.push(
      `${changes.ticketSalesWindowRemoved} lippua poistettiin: myyntiaika ei ole käynnissä`
    );
  }
  if (changes.campaignChanged) {
    messages.push("Kampanja-alennus on muuttunut");
  }
  if (changes.discountCouponRemoved) {
    messages.push(getDiscountRemovalMessage(changes.discountRemovalReason));
  }
  // A sale or campaign that ended by the clock changes only the total
  return messages.length > 0
    ? messages.join(". ")
    : "Alennus on päättynyt tai hinta on muuttunut";
}
