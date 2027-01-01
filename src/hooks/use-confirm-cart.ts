"use client";

import { useRouter } from "next/navigation";
import type { Campaign } from "@putiikkipalvelu/storefront-sdk";
import { useCart } from "@/hooks/use-cart";
import { useToast } from "@/hooks/use-toast";
import { getCartChangeMessage } from "@/lib/cart-changes";

/**
 * Last check before a payment is created: the customer must not be charged a
 * different sum than the cart showed. Returns false when the payment must not
 * be created; after a change the customer is taken back to the cart.
 */
export function useConfirmCart(campaigns: Campaign[]) {
  const router = useRouter();
  const { toast } = useToast();

  return async (): Promise<boolean> => {
    const { validateCart, confirmedTotal } = useCart.getState();
    const result = await validateCart(campaigns, confirmedTotal);

    if (!result.success || !result.data) {
      toast({
        title: "Virhe",
        description:
          result.error || "Ostoskorin tarkistus epäonnistui. Yritä uudelleen.",
        variant: "destructive",
      });
      return false;
    }

    if (result.data.hasChanges) {
      toast({
        title:
          "Ostoskorissa on tapahtunut muutoksia. Tarkista ostoskori ennen jatkamista.",
        description: getCartChangeMessage(result.data.changes),
        className:
          "bg-amber-50 border-amber-200 dark:bg-amber-900 dark:border-amber-800",
      });
      router.push("/cart");
      return false;
    }

    return true;
  };
}
