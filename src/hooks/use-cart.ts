"use client";

import type {
  ProductDetail,
  ProductVariation,
  CartItem,
  CartValidationResponse,
  Campaign,
  AppliedDiscount,
} from "@putiikkipalvelu/storefront-sdk";
import {
  getDiscountRemovalMessage,
  getDiscountApplyErrorMessage,
} from "@putiikkipalvelu/storefront-sdk";
import { create } from "zustand";
import {
  apiFetchCart,
  apiAddToCart,
  apiUpdateCartQuantity,
  apiRemoveFromCart,
  apiValidateCart,
  apiApplyDiscountCode,
  apiGetDiscountCode,
  apiRemoveDiscountCode,
} from "@/lib/actions/cartActions";
import { getGoodsTotal } from "@/lib/cart-changes";

// Re-export CartItem for backwards compatibility
export type { CartItem };

// =============================================================================
// Debounce infrastructure for quantity updates
// =============================================================================
const getItemKey = (productId: string, variationId?: string) =>
  variationId ? `${productId}:${variationId}` : productId;

// Track pending deltas, timers, and base quantities per item
const pendingDeltas = new Map<string, number>();
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const baseQuantities = new Map<string, number>(); // Quantity before pending changes (for rollback)
const DEBOUNCE_MS = 300;

type UpdateResult = { success: boolean; error?: string; code?: string };

// Latest unfinished quantity update per item, so validation can wait for it
const pendingUpdates = new Map<string, Promise<UpdateResult>>();
const trackUpdate = (itemKey: string, update: Promise<UpdateResult>) => {
  pendingUpdates.set(itemKey, update);
  return update.finally(() => {
    if (pendingUpdates.get(itemKey) === update) pendingUpdates.delete(itemKey);
  });
};

type CartState = {
  items: CartItem[];
  loading: boolean;
  error: string | null;
  discount: AppliedDiscount | null;
  discountLoading: boolean;
  discountError: string | null;
  // Campaigns from the latest validation; the page's own may come from a cache
  liveCampaigns: Campaign[] | null;
  // Goods total of the latest validation: what the customer agreed to pay
  confirmedTotal: number | null;

  // Sync with Redis
  syncWithBackend: () => Promise<void>;

  // Cart operations (all call server actions)
  addItem: (
    product: ProductDetail,
    variation?: ProductVariation
  ) => Promise<{ success: boolean; error?: string; code?: string }>;

  removeItem: (
    productId: string,
    variationId?: string
  ) => Promise<{ success: boolean; error?: string; code?: string }>;

  incrementQuantity: (
    productId: string,
    variationId?: string
  ) => Promise<{ success: boolean; error?: string; code?: string }>;

  decrementQuantity: (
    productId: string,
    variationId?: string
  ) => Promise<{ success: boolean; error?: string; code?: string }>;

  // shownTotal: the goods total on the customer's screen. A different total
  // after the validation is reported as a change.
  validateCart: (
    campaigns?: Campaign[],
    shownTotal?: number | null
  ) => Promise<{ success: boolean; data?: CartValidationResponse; error?: string }>;

  // Discount code operations
  applyDiscount: (
    code: string,
    campaigns?: Campaign[]
  ) => Promise<{ success: boolean; error?: string }>;
  removeDiscount: () => Promise<{ success: boolean; error?: string }>;
};

export const useCart = create<CartState>()((set, get) => ({
  items: [],
  loading: false,
  error: null,
  discount: null,
  discountLoading: false,
  discountError: null,
  liveCampaigns: null,
  confirmedTotal: null,

  // Load cart from Redis
  syncWithBackend: async () => {
    set({ loading: true, error: null });
    try {
      // The code stays on the backend cart over a page load and is charged at
      // checkout, so it must come back on screen together with the items
      const [data, discount] = await Promise.all([
        apiFetchCart(),
        apiGetDiscountCode(),
      ]);
      set({
        items: data.items,
        loading: false,
        ...(discount.success && { discount: discount.data.discount }),
      });
    } catch (error) {
      console.error("Failed to sync cart:", error);
      set({ loading: false });
    }
  },

  // Add item to cart
  addItem: async (product, variation) => {
    set({ loading: true, error: null });

    const result = await apiAddToCart(product.id, variation?.id, 1);

    if (result.success) {
      set({ items: result.data.items, loading: false });
      return { success: true };
    } else {
      console.error("Failed to add item:", result.error);
      set({ loading: false, error: result.error });
      return { success: false, error: result.error, code: result.code };
    }
  },

  // Remove item from cart
  removeItem: async (productId, variationId) => {
    set({ loading: true, error: null });

    const result = await apiRemoveFromCart(productId, variationId);

    if (result.success) {
      set({ items: result.data.items, loading: false });
      return { success: true };
    } else {
      console.error("Failed to remove item:", result.error);
      set({ loading: false, error: result.error });
      return { success: false, error: result.error, code: result.code };
    }
  },

  // Increment quantity (debounced)
  incrementQuantity: async (productId, variationId) => {
    const itemKey = getItemKey(productId, variationId);
    const items = get().items;
    const item = items.find(
      (i) => i.product.id === productId && i.variation?.id === variationId
    );
    if (!item) return { success: false, error: "Item not found" };

    // Save base quantity if this is the first pending change
    if (!pendingDeltas.has(itemKey)) {
      baseQuantities.set(itemKey, item.cartQuantity);
    }

    // Accumulate delta
    const currentDelta = pendingDeltas.get(itemKey) || 0;
    pendingDeltas.set(itemKey, currentDelta + 1);

    // Optimistic update
    set({
      items: items.map((i) =>
        i.product.id === productId && i.variation?.id === variationId
          ? { ...i, cartQuantity: i.cartQuantity + 1 }
          : i
      ),
      error: null,
    });

    // Clear existing timer and start new one
    const existingTimer = debounceTimers.get(itemKey);
    if (existingTimer) clearTimeout(existingTimer);

    return trackUpdate(itemKey, new Promise((resolve) => {
      const timer = setTimeout(async () => {
        const delta = pendingDeltas.get(itemKey) || 0;
        const baseQty = baseQuantities.get(itemKey) || 0;

        // Clear pending state
        pendingDeltas.delete(itemKey);
        debounceTimers.delete(itemKey);
        baseQuantities.delete(itemKey);

        if (delta === 0) {
          resolve({ success: true });
          return;
        }

        const result = await apiUpdateCartQuantity(productId, delta, variationId);

        if (result.success) {
          set({ items: result.data.items });
          resolve({ success: true });
        } else {
          console.error("Failed to update quantity:", result.error);
          // Rollback to base quantity
          set({
            items: get().items.map((i) =>
              i.product.id === productId && i.variation?.id === variationId
                ? { ...i, cartQuantity: baseQty }
                : i
            ),
            error: result.error,
          });
          resolve({ success: false, error: result.error, code: result.code });
        }
      }, DEBOUNCE_MS);

      debounceTimers.set(itemKey, timer);
    }));
  },

  // Decrement quantity (debounced)
  decrementQuantity: async (productId, variationId) => {
    const itemKey = getItemKey(productId, variationId);
    const items = get().items;
    const item = items.find(
      (i) => i.product.id === productId && i.variation?.id === variationId
    );
    if (!item) return { success: false, error: "Item not found" };

    // Guard: don't allow going below 1
    if (item.cartQuantity <= 1) {
      return { success: true };
    }

    // Save base quantity if this is the first pending change
    if (!pendingDeltas.has(itemKey)) {
      baseQuantities.set(itemKey, item.cartQuantity);
    }

    // Accumulate delta
    const currentDelta = pendingDeltas.get(itemKey) || 0;
    pendingDeltas.set(itemKey, currentDelta - 1);

    // Optimistic update
    set({
      items: items.map((i) =>
        i.product.id === productId && i.variation?.id === variationId
          ? { ...i, cartQuantity: i.cartQuantity - 1 }
          : i
      ),
      error: null,
    });

    // Clear existing timer and start new one
    const existingTimer = debounceTimers.get(itemKey);
    if (existingTimer) clearTimeout(existingTimer);

    return trackUpdate(itemKey, new Promise((resolve) => {
      const timer = setTimeout(async () => {
        const delta = pendingDeltas.get(itemKey) || 0;
        const baseQty = baseQuantities.get(itemKey) || 0;

        // Clear pending state
        pendingDeltas.delete(itemKey);
        debounceTimers.delete(itemKey);
        baseQuantities.delete(itemKey);

        if (delta === 0) {
          resolve({ success: true });
          return;
        }

        const result = await apiUpdateCartQuantity(productId, delta, variationId);

        if (result.success) {
          set({ items: result.data.items });
          resolve({ success: true });
        } else {
          console.error("Failed to update quantity:", result.error);
          // Rollback to base quantity
          set({
            items: get().items.map((i) =>
              i.product.id === productId && i.variation?.id === variationId
                ? { ...i, cartQuantity: baseQty }
                : i
            ),
            error: result.error,
          });
          resolve({ success: false, error: result.error, code: result.code });
        }
      }, DEBOUNCE_MS);

      debounceTimers.set(itemKey, timer);
    }));
  },

  // Validate cart before checkout
  validateCart: async (campaigns, shownTotal) => {
    set({ loading: true, error: null });

    // The backend must know the quantities on screen before it compares them
    const updates = await Promise.all(pendingUpdates.values());
    const failed = updates.find((update) => !update.success);
    if (failed) {
      set({ loading: false });
      return { success: false, error: failed.error };
    }

    const cartItems = get().items;
    const result = await apiValidateCart(cartItems, campaigns);

    if (result.success) {
      // Update items from validation
      set({ items: result.data.items, loading: false });

      // Handle discount removal
      if (result.data.changes.discountCouponRemoved) {
        set({
          discount: null,
          discountError: getDiscountRemovalMessage(
            result.data.changes.discountRemovalReason
          ),
        });
      }

      const liveCampaigns = result.data.campaigns ?? campaigns ?? [];
      const confirmedTotal = getGoodsTotal(
        result.data.items,
        liveCampaigns,
        get().discount
      );
      set({ liveCampaigns, confirmedTotal });
      const totalChanged = shownTotal != null && shownTotal !== confirmedTotal;

      return {
        success: true,
        data: {
          ...result.data,
          hasChanges: result.data.hasChanges || totalChanged,
        },
      };
    } else {
      console.error("Failed to validate cart:", result.error);
      set({ loading: false, error: result.error });
      return { success: false, error: result.error };
    }
  },

  // Apply discount code
  applyDiscount: async (code: string, campaigns?: Campaign[]) => {
    set({ discountLoading: true, discountError: null });

    const cartItems = get().items;
    const result = await apiApplyDiscountCode(code, cartItems, campaigns);

    if (result.success) {
      set({
        discountLoading: false,
        discount: {
          code: result.data.discount.code,
          discountType: result.data.discount.discountType,
          discountValue: result.data.discount.discountValue,
        },
      });
      return { success: true };
    } else {
      // Use the specific error message from the result
      const errorMessage =
        result.error || getDiscountApplyErrorMessage(undefined);
      set({ discountLoading: false, discountError: errorMessage });
      return { success: false, error: errorMessage };
    }
  },

  // Remove discount code
  removeDiscount: async () => {
    set({ discountLoading: true, discountError: null });

    const result = await apiRemoveDiscountCode();

    if (result.success) {
      set({ discountLoading: false, discount: null });
      return { success: true };
    } else {
      console.error("Failed to remove discount:", result.error);
      set({ discountLoading: false });
      return { success: false, error: result.error };
    }
  },
}));
