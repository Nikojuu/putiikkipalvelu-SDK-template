"use client";

import { useState } from "react";

import CustomerDataForm from "@/components/Checkout/CustomerDataForm";
import TicketHoldersForm from "@/components/Checkout/TicketHoldersForm";
import { useCart } from "@/hooks/use-cart";
import { useConfirmCart } from "@/hooks/use-confirm-cart";
import { CustomerData, customerDataSchema } from "@/lib/zodSchemas";
import {
  SelectShipmentMethod,
  type ShipmentSelection,
} from "@/components/Checkout/SelectShipmentMethod";
import {
  calculateCartWithCampaigns,
  calculateDiscountAmount,
  type Campaign,
  type ShipmentMethodsResponse,
  type TicketHolderData,
} from "@putiikkipalvelu/storefront-sdk";
import { useToast } from "@/hooks/use-toast";
import { XCircle, Loader2 } from "lucide-react";
import { CheckoutSteps } from "@/components/Checkout/CheckoutSteps";

import { getShippingOptions } from "@/lib/actions/shipmentActions";

import { useRouter } from "next/navigation";
import { apiCreateStripeCheckoutSession } from "@/lib/actions/stripeActions";
import { PayPalPayButton } from "./PayPalPayButton";
import { trackBeginCheckout } from "@/lib/gtm";

const StripeCheckoutPage = ({
  campaigns: initialCampaigns,
  showPaypal = false,
}: {
  campaigns: Campaign[];
  showPaypal?: boolean;
}) => {
  const { toast } = useToast();
  const { items: cartItems, discount, liveCampaigns } = useCart();
  const campaigns = liveCampaigns ?? initialCampaigns;
  const confirmCart = useConfirmCart(campaigns);
  const { cartTotal } = calculateCartWithCampaigns(cartItems, campaigns);

  // Calculate discount amount from discount code (if applied)
  const discountAmount = discount
    ? calculateDiscountAmount(cartTotal, discount)
    : 0;

  // Cart total after discount code (used for free shipping threshold)
  const cartTotalAfterDiscount = cartTotal - discountAmount;

  // Ticket-only / digital-only / mixed non-shippable carts don't need shipping
  const requiresShipping = cartItems.some(
    (item) => !item.isTicket && !item.isDigital
  );

  // Check if any ticket requires holder names
  const ticketItemsRequiringHolder = cartItems.filter(
    (item) => item.isTicket && item.product.ticketInfo?.requiresHolder
  );
  const requiresHolders = ticketItemsRequiringHolder.length > 0;

  const [isLoading, setIsLoading] = useState(false);
  const [customerData, setCustomerData] = useState<CustomerData | null>(null);
  const [shippingOptions, setShippingOptions] =
    useState<ShipmentMethodsResponse | null>(null);
  const [step, setStep] = useState(1);
  const [selectedShipping, setSelectedShipping] =
    useState<ShipmentSelection | null>(null);
  const [ticketHolders, setTicketHolders] = useState<
    Record<string, TicketHolderData[]> | undefined
  >(undefined);

  const router = useRouter();

  // Build steps dynamically
  const buildSteps = () => {
    const s: { number: number; title: string }[] = [
      { number: 1, title: "Asiakastiedot" },
    ];
    if (requiresHolders) {
      s.push({ number: s.length + 1, title: "Lipun haltijat" });
    }
    if (requiresShipping) {
      s.push({ number: s.length + 1, title: "Toimitustapa" });
    }
    // Non-shippable carts normally go straight to Stripe; with PayPal
    // available the buyer needs a place to choose, so add a payment step
    if (!requiresShipping && showPaypal) {
      s.push({ number: s.length + 1, title: "Maksutapa" });
    }
    return s;
  };
  const steps = buildSteps();

  // Calculate which step number each phase is at
  const holdersStep = requiresHolders ? 2 : -1;
  const shippingStep = requiresShipping
    ? (requiresHolders ? 3 : 2)
    : -1;
  const paymentChoiceStep =
    !requiresShipping && showPaypal ? steps[steps.length - 1].number : -1;

  const handleCustomerDataSubmit = async (data: CustomerData) => {
    setIsLoading(true);
    setCustomerData(data);
    if (!data) {
      return;
    }

    // If holders are needed, go to holders step
    if (requiresHolders) {
      setStep(holdersStep);
      setIsLoading(false);
      return;
    }

    // If no shipping needed and no holders, go straight to Stripe
    if (!requiresShipping) {
      // With PayPal available the buyer chooses the provider first
      if (showPaypal) {
        setStep(paymentChoiceStep);
        setIsLoading(false);
        return;
      }

      if (!(await confirmCart())) {
        setIsLoading(false);
        return;
      }

      const result = await apiCreateStripeCheckoutSession(null, data);

      if (result.success) {
        router.push(result.data.url);
      } else {
        console.error("Checkout error:", result.error);
        toast({
          title: "Virhe",
          description:
            result.error || "Maksun käsittely epäonnistui. Yritä uudelleen.",
          className: "bg-red-50 border-red-200",
        });
        setIsLoading(false);
      }
      return;
    }

    // Fetch shipping options
    const result = await getShippingOptions(
      data.postal_code,
      cartItems,
      campaigns,
      discountAmount,
      data.address,
      data.city
    );

    if (result.success) {
      setShippingOptions(result.data);
      setStep(shippingStep);
    } else {
      toast({
        title: "Virhe haettaessa toimitustapoja",
        description: result.error || "Yritä myöhemmin uudestaan",
        className:
          "bg-red-50 border-red-200 dark:bg-red-900 dark:border-red-800",
        action: (
          <div className="flex items-center space-x-2">
            <XCircle className="h-5 w-5 text-red-500 dark:text-red-400" />
            <div className="flex flex-col"></div>
          </div>
        ),
      });
      console.error("Error fetching shipping options:", result.error);
    }

    setIsLoading(false);
  };

  const handleTicketHoldersSubmit = async (
    holders: Record<string, TicketHolderData[]>
  ) => {
    setIsLoading(true);
    setTicketHolders(holders);

    // If no shipping, go straight to Stripe
    if (!requiresShipping) {
      const validatedCustomerData = customerDataSchema.safeParse(customerData);
      if (!validatedCustomerData.success) {
        setIsLoading(false);
        return;
      }

      if (showPaypal) {
        setStep(paymentChoiceStep);
        setIsLoading(false);
        return;
      }

      if (!(await confirmCart())) {
        setIsLoading(false);
        return;
      }

      const result = await apiCreateStripeCheckoutSession(
        null,
        validatedCustomerData.data,
        holders
      );

      if (result.success) {
        router.push(result.data.url);
      } else {
        console.error("Checkout error:", result.error);
        toast({
          title: "Virhe",
          description:
            result.error || "Maksun käsittely epäonnistui. Yritä uudelleen.",
          className: "bg-red-50 border-red-200",
        });
        setIsLoading(false);
      }
      return;
    }

    // Fetch shipping options
    const result = await getShippingOptions(
      customerData!.postal_code,
      cartItems,
      campaigns,
      discountAmount,
      customerData!.address,
      customerData!.city
    );

    if (result.success) {
      setShippingOptions(result.data);
      setStep(shippingStep);
    } else {
      toast({
        title: "Virhe haettaessa toimitustapoja",
        description: result.error || "Yritä myöhemmin uudestaan",
        className:
          "bg-red-50 border-red-200 dark:bg-red-900 dark:border-red-800",
      });
    }

    setIsLoading(false);
  };

  const handleStripeCheckout = async () => {
    // Prevent double submission
    if (isLoading) return;
    setIsLoading(true);

    trackBeginCheckout(cartItems, cartTotalAfterDiscount, discount?.code);

    // Revalidate customer data with Zod schema
    const validationResult = customerDataSchema.safeParse(customerData);
    if (!validationResult.success) {
      console.error("Customer data validation failed:", validationResult.error);
      setIsLoading(false);
      return;
    }

    // Use the validated data
    const validatedCustomerData = validationResult.data;

    // Convert to the format expected by the checkout API
    const chosenShipmentMethod = selectedShipping
      ? {
          shipmentMethodId: selectedShipping.shipmentMethodId,
          pickupId: selectedShipping.pickupPointId,
          serviceId: selectedShipping.serviceId,
        }
      : null;

    if (!(await confirmCart())) {
      setIsLoading(false);
      return;
    }

    const result = await apiCreateStripeCheckoutSession(
      chosenShipmentMethod,
      validatedCustomerData,
      ticketHolders
    );

    if (result.success) {
      router.push(result.data.url);
    } else {
      console.error("Checkout error:", result.error);
      toast({
        title: "Virhe",
        description: result.error || "Maksun käsittely epäonnistui. Yritä uudelleen.",
        className: "bg-red-50 border-red-200",
      });
      setIsLoading(false);
    }
  };

  const handleGoBack = () => {
    if (step > 1) {
      const newStep = step - 1;
      setStep(newStep);

      // Reset data based on the new step
      if (newStep === 1) {
        setSelectedShipping(null);
      }
    }
  };

  return (
    <div className="max-w-screen-2xl mx-auto px-4 mt-24 md:mt-48 mb-12">
      <CheckoutSteps currentStep={step} steps={steps} />

      {step === 1 && (
        <CustomerDataForm
          handleSubmit={handleCustomerDataSubmit}
          initialData={customerData}
          isLoading={isLoading}
        />
      )}

      {step === holdersStep && requiresHolders && (
        <TicketHoldersForm
          ticketItems={ticketItemsRequiringHolder}
          onSubmit={handleTicketHoldersSubmit}
          initialData={ticketHolders}
          isLoading={isLoading}
        />
      )}

      {step === shippingStep && requiresShipping && (
        <>
          <div className="mt-6 flex justify-start mx-auto max-w-screen-2xl">
            <SelectShipmentMethod
              shippingOptions={shippingOptions}
              onSelect={setSelectedShipping}
              cartTotal={cartTotalAfterDiscount}
            />
          </div>
          <div className="mt-12 flex justify-between items-center mx-auto max-w-2xl gap-4">
            <button
              onClick={handleGoBack}
              className="group inline-flex items-center gap-2 px-6 py-3 border border-charcoal/30 text-charcoal font-secondary text-sm tracking-wider uppercase transition-all duration-300 hover:border-rose-gold hover:text-rose-gold"
            >
              <svg
                className="w-4 h-4 transition-transform duration-300 group-hover:-translate-x-1"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M7 16l-4-4m0 0l4-4m-4 4h18"
                />
              </svg>
              <span>Takaisin</span>
            </button>
            <button
              type="button"
              onClick={handleStripeCheckout}
              disabled={!selectedShipping || isLoading}
              className="group inline-flex items-center gap-3 px-8 py-4 bg-charcoal text-warm-white font-secondary text-sm tracking-wider uppercase transition-all duration-300 hover:bg-rose-gold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Odota</span>
                </>
              ) : (
                <>
                  <span>Siirry maksamaan</span>
                  <svg
                    className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M17 8l4 4m0 0l-4 4m4-4H3"
                    />
                  </svg>
                </>
              )}
            </button>
          </div>
          {showPaypal && (
            <div className="mt-8 mx-auto max-w-2xl flex flex-col items-center gap-4">
              <div className="flex items-center gap-4 w-full max-w-xs">
                <div className="flex-1 h-[1px] bg-charcoal/20" />
                <span className="text-sm text-charcoal/60 font-secondary uppercase tracking-wider">
                  tai
                </span>
                <div className="flex-1 h-[1px] bg-charcoal/20" />
              </div>
              <PayPalPayButton
                customerData={customerData}
                shipment={
                  selectedShipping
                    ? {
                        shipmentMethodId: selectedShipping.shipmentMethodId,
                        pickupId: selectedShipping.pickupPointId,
                        serviceId: selectedShipping.serviceId,
                      }
                    : null
                }
                ticketHolders={ticketHolders}
                disabled={!selectedShipping || isLoading}
                onLoadingChange={setIsLoading}
                onBeforeCheckout={confirmCart}
                cartItems={cartItems}
                cartTotal={cartTotalAfterDiscount}
                discountCode={discount?.code}
              />
            </div>
          )}
        </>
      )}

      {step === paymentChoiceStep && paymentChoiceStep !== -1 && (
        <div className="mt-12 mx-auto max-w-2xl flex flex-col items-center gap-6">
          <button
            type="button"
            onClick={handleStripeCheckout}
            disabled={isLoading}
            className="group inline-flex items-center gap-3 px-8 py-4 bg-charcoal text-warm-white font-secondary text-sm tracking-wider uppercase transition-all duration-300 hover:bg-rose-gold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Odota</span>
              </>
            ) : (
              <span>Siirry maksamaan</span>
            )}
          </button>
          <div className="flex items-center gap-4 w-full max-w-xs">
            <div className="flex-1 h-[1px] bg-charcoal/20" />
            <span className="text-sm text-charcoal/60 font-secondary uppercase tracking-wider">
              tai
            </span>
            <div className="flex-1 h-[1px] bg-charcoal/20" />
          </div>
          <PayPalPayButton
            customerData={customerData}
            shipment={null}
            ticketHolders={ticketHolders}
            disabled={isLoading}
            onLoadingChange={setIsLoading}
            onBeforeCheckout={confirmCart}
            cartItems={cartItems}
            cartTotal={cartTotalAfterDiscount}
            discountCode={discount?.code}
          />
        </div>
      )}

    </div>
  );
};

export default StripeCheckoutPage;
