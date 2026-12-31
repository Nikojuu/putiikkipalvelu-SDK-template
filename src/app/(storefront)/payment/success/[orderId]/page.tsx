import { CheckCircle, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";

import Link from "next/link";
import Image from "next/image";
import { Metadata } from "next";
import { imgproxyUrl } from "@/lib/imgproxy-loader";
import { storefront } from "@/lib/storefront";
import type { Order } from "@putiikkipalvelu/storefront-sdk";
import { PurchaseTracker } from "@/components/Checkout/PurchaseTracker";

export const metadata: Metadata = {
  title: "Kiitos tilauksestasi!",
  description: "Kiitos tilauksestasi! Tässä yhteenveto ostoksestasi.",
  robots: {
    index: false,
    follow: false,
  },
  openGraph: {
    title: "Kiitos tilauksestasi!",
    type: "website",
  },
};

export default async function PaymentSuccessPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;

  let order: Order | null = null;
  try {
    order = await storefront.order.get(orderId);
  } catch {
    order = null;
  }
  if (!order) {
    return (
      <section className="pt-8 md:pt-16 pb-16 bg-warm-white min-h-screen">
        <div className="container mx-auto px-4 max-w-screen-xl">
          <div className="relative bg-cream/30 border border-rose-gold/10 p-8 md:p-12 text-center max-w-2xl mx-auto mt-16">
            {/* Corner accents */}
            <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
            <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
            <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
            <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

            <h1 className="font-primary text-2xl md:text-3xl font-semibold text-burnt-orange">
              Tilausta ei löytynyt tai tapahtui virhe.
            </h1>
          </div>
        </div>
      </section>
    );
  }

  // A cancelled/failed order can land here too (e.g. a cancel leg whose
  // redirect fell back to the success-page shape). NEVER render a receipt or
  // fire the GA purchase event for money that never moved.
  if (order.status === "FAILED" || order.status === "CANCELLED") {
    return (
      <section className="pt-8 md:pt-16 pb-16 bg-warm-white min-h-screen">
        <div className="container mx-auto px-4 max-w-screen-xl">
          <div className="relative bg-cream/30 border border-rose-gold/10 p-8 md:p-12 text-center max-w-2xl mx-auto mt-16">
            <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
            <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
            <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
            <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

            <h1 className="font-primary text-2xl md:text-3xl font-semibold text-burnt-orange">
              Maksu peruuntui
            </h1>
            <p className="mt-4 text-charcoal/70">
              Tilausta ei ole veloitettu. Voit yrittää tilaamista uudelleen —
              jos sinulla on kysyttävää, ota yhteyttä asiakaspalveluumme.
            </p>
            <Button asChild className="mt-8">
              <Link href="/">Kotisivulle</Link>
            </Button>
          </div>
        </div>
      </section>
    );
  }

  // A PENDING PayPal order can land here: an eCheck-funded capture that clears
  // over days. Show a "payment being confirmed" panel instead of a receipt —
  // and never fire the GA purchase event for money that may still fail.
  // PayPal ONLY: a Stripe redirect routinely outruns its webhook by a moment,
  // and hiding the receipt + dropping the purchase event for those orders
  // would silently under-report ad attribution (pre-PayPal behavior kept).
  if (order.status === "PENDING" && order.paymentProvider === "PAYPAL") {
    return (
      <section className="pt-8 md:pt-16 pb-16 bg-warm-white min-h-screen">
        <div className="container mx-auto px-4 max-w-screen-xl">
          <div className="relative bg-cream/30 border border-rose-gold/10 p-8 md:p-12 text-center max-w-2xl mx-auto mt-16">
            <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
            <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
            <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
            <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

            <h1 className="font-primary text-2xl md:text-3xl font-semibold text-charcoal">
              Maksua vahvistetaan
            </h1>
            <p className="mt-4 text-charcoal/70">
              Saat tilausvahvistuksen sähköpostitse heti kun maksu on
              käsitelty.
            </p>
            <Button asChild className="mt-8">
              <Link href="/">Kotisivulle</Link>
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const formatPrice = (price: number) => {
    if (price === 0) {
      return <span className="text-green-600 font-semibold">Ilmainen</span>;
    }
    return `${(price / 100).toFixed(2)} €`;
  };

  const productItems = order.OrderLineItems.filter(
    (item) => item.itemType !== "SHIPPING",
  );
  const shippingItem = order.OrderLineItems.find(
    (item) => item.itemType === "SHIPPING",
  );

  // Delivery is taxed at the rates of the goods sold. The rate stored on the
  // shipment method is only their weighted average, so it is never shown.
  // Free campaign lines carry no value and therefore no share of the delivery.
  const paidItems = productItems.filter((item) => item.price * item.quantity > 0);
  const shippingVatRates = [
    ...new Set(
      (paidItems.length > 0 ? paidItems : productItems).map((item) =>
        Number(item.vatRate),
      ),
    ),
  ];

  return (
    <section className="pt-8 md:pt-16 pb-16 bg-warm-white min-h-screen">
      <PurchaseTracker
        orderNumber={String(order.orderNumber)}
        totalAmount={order.totalAmount}
        shippingCost={shippingItem?.totalAmount}
        discountCode={order.discountCodeValue ?? undefined}
        items={productItems.map((item) => ({
          id: item.productCode,
          name: item.name,
          price: item.price,
          quantity: item.quantity,
        }))}
      />
      <div className="container mx-auto px-4 max-w-screen-xl">
        {/* Success Header */}
        <div className="text-center mb-12 md:mb-16">
          {/* Decorative top element */}
          <div className="flex items-center justify-center gap-3 mb-6">
            <div className="w-8 h-[1px] bg-gradient-to-r from-transparent to-rose-gold/40" />
            <div className="w-2 h-2 bg-rose-gold/30 diamond-shape" />
            <div className="w-8 h-[1px] bg-gradient-to-l from-transparent to-rose-gold/40" />
          </div>

          <CheckCircle className="h-16 w-16 md:h-20 md:w-20 text-sage-green mx-auto mb-6" />

          <h1 className="font-primary text-3xl md:text-4xl lg:text-5xl font-bold text-charcoal mb-4">
            Kiitos tilauksestasi!
          </h1>

          <div className="font-secondary text-charcoal/70 space-y-2">
            <p className="text-base md:text-lg">
              Tilausnumero:{" "}
              <span className="font-semibold text-charcoal">
                #{order.orderNumber}
              </span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
          {/* Order Line Items */}
          <div className="relative bg-cream/30 border border-rose-gold/10 p-6 md:p-8">
            {/* Corner accents */}
            <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
            <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
            <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
            <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

            <div className="mb-6">
              <h2 className="font-primary text-xl md:text-2xl font-semibold text-charcoal flex items-center gap-2 mb-2">
                <CheckCircle className="h-5 w-5 text-sage-green" />
                Tilatut tuotteet
              </h2>
              <p className="font-secondary text-sm text-charcoal/60">
                Yhteenveto ostoksestasi
              </p>
            </div>

            <div className="space-y-4">
              {order.OrderLineItems.map((item, index) => (
                <div
                  key={item.id}
                  className="border-b border-rose-gold/10 pb-4 last:border-b-0"
                >
                  <div className="flex gap-4">
                    {item.images.length > 0 && (
                      <div className="w-16 h-16 flex-shrink-0">
                        <img
                          src={imgproxyUrl(item.images[0], 150)}
                          alt={item.name}
                          className="rounded-md object-cover w-full h-full border border-rose-gold/10"
                          loading="lazy"
                        />
                      </div>
                    )}
                    <div className="flex-1">
                      <h3 className="font-primary font-semibold text-charcoal mb-1">
                        {item.name}
                      </h3>
                      <div className="font-secondary text-sm text-charcoal/60 space-y-0.5">
                        {item.optionName && item.optionValue && (
                          <p>
                            {item.optionName}: {item.optionValue}
                          </p>
                        )}
                        <p>Määrä: {item.quantity} kpl</p>
                        <p>Yksikköhinta: {formatPrice(item.price)}</p>
                        {/* 0 % = seller outside the VAT register (or no VAT):
                            no rate may be shown */}
                        {Number(item.vatRate) > 0 && (
                          <p>
                            ALV:{" "}
                            {Number(item.vatRate).toFixed(1).replace(".", ",")}%
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-secondary font-semibold text-charcoal">
                        {formatPrice(item.totalAmount)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Shipment Method & Customer Info */}
          <div className="space-y-6 lg:space-y-8">
            {/* Shipment Method */}
            {order.orderShipmentMethod && (
              <div className="relative bg-cream/30 border border-rose-gold/10 p-6 md:p-8">
                {/* Corner accents */}
                <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
                <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
                <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
                <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

                <h2 className="font-primary text-xl md:text-2xl font-semibold text-charcoal flex items-center gap-2 mb-6">
                  <Truck className="h-5 w-5 text-burnt-orange" />
                  Toimitus
                </h2>
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    {order.orderShipmentMethod.logo && (
                      <Image
                        src={order.orderShipmentMethod.logo}
                        alt={order.orderShipmentMethod.name}
                        width={40}
                        height={40}
                        className="w-10 h-10 object-contain"
                      />
                    )}
                    <div>
                      <h3 className="font-primary font-semibold text-charcoal">
                        {order.orderShipmentMethod.name}
                      </h3>
                      {order.orderShipmentMethod.description && (
                        <p className="font-secondary text-sm text-charcoal/60">
                          {order.orderShipmentMethod.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="h-[1px] bg-gradient-to-r from-transparent via-rose-gold/20 to-transparent" />

                  <div className="flex justify-between items-center font-secondary">
                    <span className="text-charcoal/60">Toimituskulu:</span>
                    <span className="font-semibold text-charcoal">
                      {formatPrice(order.orderShipmentMethod.price)}
                    </span>
                  </div>

                  {shippingVatRates.some((rate) => rate > 0) && (
                    <div className="flex justify-between items-center font-secondary">
                      <span className="text-charcoal/60">ALV:</span>
                      <span className="text-charcoal">
                        {shippingVatRates
                          .map((rate) => `${rate.toFixed(1).replace(".", ",")}%`)
                          .join(" / ")}
                      </span>
                    </div>
                  )}

                  {order.orderShipmentMethod.trackingNumber && (
                    <>
                      <div className="h-[1px] bg-gradient-to-r from-transparent via-rose-gold/20 to-transparent" />
                      <div>
                        <p className="font-secondary text-sm text-charcoal/60 mb-1">
                          Seurantanumero:
                        </p>
                        <p className="font-mono font-semibold text-charcoal">
                          {order.orderShipmentMethod.trackingNumber}
                        </p>
                      </div>
                    </>
                  )}

                  {order.orderShipmentMethod.trackingUrls &&
                    order.orderShipmentMethod.trackingUrls.length > 0 && (
                      <div className="space-y-2">
                        <p className="font-secondary text-sm text-charcoal/60">
                          Seuranta:
                        </p>
                        <div className="flex flex-col gap-2">
                          {order.orderShipmentMethod.trackingUrls.map(
                            (url, index) => (
                              <a
                                key={index}
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-secondary text-sm text-burnt-orange hover:text-rose-gold underline transition-colors duration-300"
                              >
                                Seuraa lähetystä #{index + 1}
                              </a>
                            ),
                          )}
                        </div>
                      </div>
                    )}
                </div>
              </div>
            )}

            {/* Customer Information */}
            {order.orderCustomerData && (
              <div className="relative bg-cream/30 border border-rose-gold/10 p-6 md:p-8">
                {/* Corner accents */}
                <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
                <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
                <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
                <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

                <h2 className="font-primary text-xl md:text-2xl font-semibold text-charcoal mb-6">
                  Toimitusosoite
                </h2>

                <div className="font-secondary space-y-1 text-charcoal/70">
                  <p className="font-semibold text-charcoal">
                    {order.orderCustomerData.firstName}{" "}
                    {order.orderCustomerData.lastName}
                  </p>
                  {order.orderCustomerData.companyName && (
                    <p>
                      {order.orderCustomerData.companyName}
                      {order.orderCustomerData.businessId &&
                        ` (Y-tunnus ${order.orderCustomerData.businessId})`}
                    </p>
                  )}
                  <p>{order.orderCustomerData.address}</p>
                  <p>
                    {order.orderCustomerData.postalCode}{" "}
                    {order.orderCustomerData.city}
                  </p>
                  <p>{order.orderCustomerData.email}</p>
                  {order.orderCustomerData.phone && (
                    <p>{order.orderCustomerData.phone}</p>
                  )}
                </div>
              </div>
            )}

            {/* Order Total */}
            <div className="relative bg-cream/30 border border-rose-gold/10 p-6 md:p-8">
              {/* Corner accents */}
              <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
              <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
              <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
              <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

              <h2 className="font-primary text-xl md:text-2xl font-semibold text-charcoal mb-6">
                Yhteensä
              </h2>

              <div className="space-y-3 font-secondary">
                <div className="flex justify-between items-center text-charcoal/70">
                  <span>Tuotteet:</span>
                  <span>
                    {formatPrice(
                      order.OrderLineItems.reduce(
                        (sum, item) => sum + item.totalAmount,
                        0,
                      ),
                    )}
                  </span>
                </div>

                {order.discountCodeValue &&
                  order.discountAmount &&
                  order.discountAmount > 0 && (
                    <div className="flex justify-between items-center text-charcoal/70">
                      <span>Alennuskoodi: {order.discountCodeValue}</span>
                      <span className="text-green-600 font-semibold">
                        -{formatPrice(order.discountAmount)}
                      </span>
                    </div>
                  )}

                {order.orderShipmentMethod && (
                  <div className="flex justify-between items-center text-charcoal/70">
                    <span>Toimitus:</span>
                    <span>{formatPrice(order.orderShipmentMethod.price)}</span>
                  </div>
                )}

                <div className="h-[1px] bg-gradient-to-r from-transparent via-rose-gold/20 to-transparent my-2" />

                <div className="flex justify-between items-center font-primary text-lg md:text-xl font-bold text-charcoal">
                  <span>Yhteensä:</span>
                  <span>
                    {formatPrice(
                      order.totalAmount -
                        (order.discountAmount ?? 0) +
                        (order.orderShipmentMethod?.price || 0),
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Next Steps */}
        <div className="relative mt-12 md:mt-16 max-w-3xl mx-auto bg-cream/30 border border-rose-gold/10 p-6 md:p-8">
          {/* Corner accents */}
          <div className="absolute top-0 left-0 w-6 h-6 border-l-2 border-t-2 border-rose-gold/30" />
          <div className="absolute top-0 right-0 w-6 h-6 border-r-2 border-t-2 border-rose-gold/30" />
          <div className="absolute bottom-0 left-0 w-6 h-6 border-l-2 border-b-2 border-rose-gold/30" />
          <div className="absolute bottom-0 right-0 w-6 h-6 border-r-2 border-b-2 border-rose-gold/30" />

          <h2 className="font-primary text-xl md:text-2xl font-semibold text-charcoal mb-6">
            Mitä tapahtuu seuraavaksi?
          </h2>

          <div className="space-y-4 font-secondary text-charcoal/70 mb-8">
            <div className="flex items-start gap-4">
              <div className="w-8 h-8 rounded-full bg-sage-green/20 text-sage-green flex items-center justify-center text-sm font-bold flex-shrink-0 border border-sage-green/30">
                1
              </div>
              <p className="pt-1">
                Saat tilausvahvistuksen sähköpostiisi muutaman minuutin sisällä.
              </p>
            </div>
            <div className="flex items-start gap-4">
              <div className="w-8 h-8 rounded-full bg-sage-green/20 text-sage-green flex items-center justify-center text-sm font-bold flex-shrink-0 border border-sage-green/30">
                2
              </div>
              <p className="pt-1">
                Käsittelemme tilauksesi ja lähetämme sen valitsemallasi
                toimitustavalla.
              </p>
            </div>
            <div className="flex items-start gap-4">
              <div className="w-8 h-8 rounded-full bg-sage-green/20 text-sage-green flex items-center justify-center text-sm font-bold flex-shrink-0 border border-sage-green/30">
                3
              </div>
              <p className="pt-1">
                Saat seurantakoodin, kun lähetys on matkalla sinulle.
              </p>
            </div>
          </div>

          {/* Decorative separator */}
          <div className="h-[1px] bg-gradient-to-r from-transparent via-rose-gold/20 to-transparent mb-6" />

          <Link href="/" className="block">
            <Button className="w-full bg-burnt-orange hover:bg-burnt-orange/90 text-warm-white font-secondary tracking-wide transition-all duration-300 py-6 text-base">
              Palaa etusivulle
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
}
