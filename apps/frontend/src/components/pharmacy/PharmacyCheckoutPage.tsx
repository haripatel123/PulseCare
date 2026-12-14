import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  CreditCard,
  MapPin,
  FileText,
  Loader2,
  ShoppingBag,
  Zap,
} from 'lucide-react';
import { PageTransition } from '../../motion/PageTransition';
import { fadeInUp } from '../../motion/presets';
import { SHOW_SANDBOX_UI } from '../../utils/sandboxUi';
import {
  pharmacyCommerceApi,
  prescriptionsApi,
  profileApi,
  authApi,
} from '../../services/api';
import type { Cart, CommerceOrder, Prescription } from '../../types';

export const PharmacyCheckoutPage: React.FC = () => {
  const navigate = useNavigate();
  const [currentUser] = useState(() => authApi.getSavedAuth().user);

  const [cart, setCart] = useState<Cart | null>(null);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Address fields
  const [deliveryName, setDeliveryName] = useState(currentUser?.fullName || '');
  const [deliveryPhone, setDeliveryPhone] = useState(currentUser?.phone || '');
  const [phoneFromProfile, setPhoneFromProfile] = useState<boolean>(Boolean(currentUser?.phone));
  const [deliveryStreet, setDeliveryStreet] = useState('');
  const [deliveryCity, setDeliveryCity] = useState('');
  const [deliveryState, setDeliveryState] = useState('');
  const [deliveryPincode, setDeliveryPincode] = useState('');
  const [selectedPrescriptionId, setSelectedPrescriptionId] = useState<string>('');
  const [orderNotes, setOrderNotes] = useState('');

  // Confirmation state
  const [confirmedOrder, setConfirmedOrder] = useState<CommerceOrder | null>(null);

  useEffect(() => {
    if (!currentUser) {
      navigate('/login?next=/checkout');
      return;
    }

    const initData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [cartData, profileData, rxList] = await Promise.all([
          pharmacyCommerceApi.getCart(),
          profileApi.get().catch(() => null),
          prescriptionsApi.mine().catch(() => [] as Prescription[]),
        ]);

        if (!cartData || cartData.items.length === 0) {
          navigate('/cart');
          return;
        }

        setCart(cartData);

        // Pre-fill address if available
        if (profileData) {
          if (profileData.fullName) setDeliveryName(prev => prev || profileData.fullName || '');
          if (profileData.phone) {
            setDeliveryPhone(prev => {
              if (prev) return prev;
              setPhoneFromProfile(true);
              return profileData.phone || '';
            });
          }
          if (profileData.addressStreet) setDeliveryStreet(prev => prev || profileData.addressStreet || '');
          if (profileData.addressCity) setDeliveryCity(prev => prev || profileData.addressCity || '');
          if (profileData.addressState) setDeliveryState(prev => prev || profileData.addressState || '');
          if (profileData.addressPincode) setDeliveryPincode(prev => prev || profileData.addressPincode || '');
        }

        // Filter signed prescriptions
        const signedRxs = (rxList || []).filter(r => r.status === 'SIGNED');
        setPrescriptions(signedRxs);
        if (signedRxs.length > 0) {
          setSelectedPrescriptionId(prev => prev || signedRxs[0].id);
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to load checkout details');
      } finally {
        setLoading(false);
      }
    };

    initData();
  }, [navigate]);

  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise(resolve => {
      if ((window as any).Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handlePlaceOrder = async (e: React.FormEvent, forceSandbox: boolean = false) => {
    e.preventDefault();
    if (!cart || cart.items.length === 0) return;

    if (!deliveryName.trim() || !deliveryPhone.trim() || !deliveryStreet.trim() || !deliveryCity.trim() || !deliveryState.trim() || !deliveryPincode.trim()) {
      setError('Please fill in all required delivery address fields.');
      return;
    }

    if (!forceSandbox && cart.hasPrescriptionItems && prescriptions.length > 0 && !selectedPrescriptionId) {
      setError('Your cart contains prescription items. Please select a valid doctor-signed prescription.');
      return;
    }

    setSubmitting(true);
    setError(null);

    // If the patient typed a phone that wasn't on their profile yet, persist
    // it back so the next order starts pre-filled.
    const trimmedPhone = deliveryPhone.trim();
    if (!phoneFromProfile && trimmedPhone) {
      profileApi.update({ phone: trimmedPhone })
        .then(() => setPhoneFromProfile(true))
        .catch(() => { /* non-blocking */ });
    }

    try {
      // 1. Create order on backend — supports both normal Prescription Buy and Force Buy (dev/sandbox waiver)
      const hasPrescription = cart.hasPrescriptionItems && selectedPrescriptionId;
      const isForceBuy = forceSandbox || (cart.hasPrescriptionItems && !hasPrescription);

      const checkoutResp = await pharmacyCommerceApi.createCheckoutOrder({
        deliveryName: deliveryName.trim(),
        deliveryPhone: deliveryPhone.trim(),
        deliveryStreet: deliveryStreet.trim(),
        deliveryCity: deliveryCity.trim(),
        deliveryState: deliveryState.trim(),
        deliveryPincode: deliveryPincode.trim(),
        prescriptionId: hasPrescription ? selectedPrescriptionId : undefined,
        notes: (orderNotes.trim() ? orderNotes.trim() + ' ' : '') + (isForceBuy ? '[FORCE_BUY]' : ''),
        forceBuy: isForceBuy,
      });

      if (forceSandbox) {
        // User explicitly chose "Instant Test / Sandbox Payment"
        const fallbackPaymentId = 'pay_sim_' + Math.random().toString(36).substring(2, 10);
        const verifiedOrder = await pharmacyCommerceApi.verifyPayment({
          razorpayOrderId: checkoutResp.razorpayOrderId,
          razorpayPaymentId: fallbackPaymentId,
          razorpaySignature: 'sandbox_signature',
        });
        setConfirmedOrder(verifiedOrder);
        setSubmitting(false);
        return;
      }

      // User chose "Pay with Razorpay" -> Launch real Razorpay Payment Window without bypassing
      const scriptLoaded = await loadRazorpayScript();

      if (!scriptLoaded) {
        throw new Error('Razorpay SDK script could not be loaded. Please check your internet connection or use Instant Test Payment.');
      }

      // 2. Open official Razorpay Checkout dialog
      const options: any = {
        key: checkoutResp.keyId || 'rzp_test_TuvH1793SLzCcO',
        amount: checkoutResp.amountPaise,
        currency: checkoutResp.currency || 'INR',
        name: 'PulseCare Online Pharmacy',
        description: `Order ${checkoutResp.orderNumber}`,
        prefill: {
          name: deliveryName,
          email: currentUser?.email || 'patient@pulsecare.com',
          contact: deliveryPhone,
        },
        theme: {
          color: '#0f766e',
        },
        modal: {
          ondismiss: function () {
            setSubmitting(false);
          },
        },
        handler: async function (resp: any) {
          try {
            const verifiedOrder = await pharmacyCommerceApi.verifyPayment({
              razorpayOrderId: checkoutResp.razorpayOrderId,
              razorpayPaymentId: resp.razorpay_payment_id || ('pay_' + Math.random().toString(36).substring(2, 10)),
              razorpaySignature: resp.razorpay_signature || 'sandbox_signature',
            });
            setConfirmedOrder(verifiedOrder);
          } catch (verifyErr: any) {
            setError(verifyErr?.message || 'Payment verification failed. Please contact support.');
          } finally {
            setSubmitting(false);
          }
        },
      };

      // Only pass order_id if it was created on Razorpay cloud servers, not offline/simulated,
      // so the Razorpay checkout modal opens smoothly in test mode without 400 ID validation errors!
      if (checkoutResp.razorpayOrderId && !checkoutResp.razorpayOrderId.startsWith('order_sim_')) {
        options.order_id = checkoutResp.razorpayOrderId;
      }

      const rzp = new (window as any).Razorpay(options);
      rzp.on('payment.failed', function (resp: any) {
        setError(`Payment failed: ${resp.error?.description || 'Transaction cancelled'}`);
        setSubmitting(false);
      });
      rzp.open();
    } catch (err: any) {
      console.warn('Razorpay checkout error:', err);
      setError(err?.message || 'Failed to complete checkout');
      setSubmitting(false);
    }
  };

  const formatPrice = (paise?: number) => {
    if (!paise) return '₹0.00';
    return `₹${(paise / 100).toFixed(2)}`;
  };

  if (confirmedOrder) {
    return (
      <PageTransition style={{ width: '100%', maxWidth: '720px', margin: '48px auto', padding: '0 24px', boxSizing: 'border-box' }}>
        <motion.div
          {...fadeInUp}
          style={{
            background: '#fff',
            borderRadius: 20,
            padding: '44px 32px',
            border: '1px solid rgba(15, 23, 42, 0.09)',
            textAlign: 'center',
            boxShadow: '0 12px 32px rgba(11, 63, 58, 0.06)',
          }}
        >
          <div style={{ width: 60, height: 60, borderRadius: '50%', background: '#eaf6f2', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
            <CheckCircle2 size={32} color="#0f766e" />
          </div>

          <h1 style={{ fontSize: 26, fontWeight: 600, color: '#0b3f3a', margin: '0 0 8px 0' }}>
            Order placed.
          </h1>
          <p style={{ color: '#52736d', fontSize: 14, margin: '0 0 28px 0', lineHeight: 1.55 }}>
            We'll let you know on WhatsApp and SMS as soon as it ships.
          </p>

          <div style={{ background: '#f6faf8', borderRadius: 14, padding: '18px 22px', border: '1px solid rgba(15, 23, 42, 0.09)', marginBottom: 28, textAlign: 'left' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid rgba(15, 23, 42, 0.08)' }}>
              <span style={{ fontSize: 13, color: '#52736d' }}>Order number</span>
              <span style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a', fontFamily: 'ui-monospace, monospace' }}>{confirmedOrder.orderNumber}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid rgba(15, 23, 42, 0.08)' }}>
              <span style={{ fontSize: 13, color: '#52736d' }}>Payment</span>
              <span style={{ fontSize: 13, fontWeight: 500, color: '#0f766e' }}>
                {confirmedOrder.paymentStatus === 'PAID' ? 'Paid' : String(confirmedOrder.paymentStatus).toLowerCase()}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12, paddingBottom: 12, borderBottom: '1px solid rgba(15, 23, 42, 0.08)', gap: 16 }}>
              <span style={{ fontSize: 13, color: '#52736d', flexShrink: 0 }}>Delivering to</span>
              <span style={{ fontSize: 13, color: '#0b3f3a', textAlign: 'right', lineHeight: 1.5 }}>
                <span style={{ fontWeight: 500 }}>{confirmedOrder.deliveryName}</span><br />
                {confirmedOrder.deliveryStreet}, {confirmedOrder.deliveryCity}, {confirmedOrder.deliveryPincode}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span style={{ fontSize: 13, color: '#52736d' }}>Total paid</span>
              <span style={{ fontSize: 16, fontWeight: 600, color: '#0f766e', fontVariantNumeric: 'tabular-nums' }}>{formatPrice(confirmedOrder.totalPaise)}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              onClick={() => navigate('/orders/pharmacy')}
              style={{
                background: '#0f766e',
                color: '#fff',
                border: 'none',
                borderRadius: 12,
                padding: '11px 20px',
                fontSize: 14,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <ShoppingBag size={16} /> View my orders
            </button>
            <button
              onClick={() => navigate('/store')}
              style={{
                background: 'transparent',
                color: '#0b3f3a',
                border: '1px solid rgba(15, 23, 42, 0.14)',
                borderRadius: 12,
                padding: '11px 20px',
                fontSize: 14,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Back to store
            </button>
          </div>
        </motion.div>
      </PageTransition>
    );
  }

  return (
    <PageTransition style={{ width: '100%', maxWidth: '1200px', margin: '36px auto', padding: '0 24px 80px', boxSizing: 'border-box' }}>
      <button
        onClick={() => navigate('/cart')}
        style={{
          background: 'transparent',
          border: 'none',
          color: '#0f766e',
          fontSize: 14,
          fontWeight: 600,
          cursor: 'pointer',
          padding: '6px 0',
          marginBottom: 20,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        <ArrowLeft size={16} /> Back to cart
      </button>

      <h1 style={{ fontSize: 30, fontWeight: 600, color: '#0b3f3a', margin: '0 0 6px 0', letterSpacing: '-0.02em' }}>
        Checkout
      </h1>
      <p style={{ color: '#52736d', margin: '0 0 28px 0', fontSize: 14 }}>
        Confirm where we're sending the order and complete payment.
      </p>

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 14, padding: '14px 18px', marginBottom: 24, color: '#991b1b', display: 'flex', alignItems: 'center', gap: 10 }}>
          <AlertTriangle size={18} />
          <span style={{ fontSize: 14 }}>{error}</span>
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 300, gap: 12, color: '#0f766e' }}>
          <Loader2 className="animate-spin" size={28} />
          <span style={{ fontWeight: 500 }}>Loading your checkout</span>
        </div>
      ) : (
        <form onSubmit={handlePlaceOrder} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 32, alignItems: 'start' }}>
          {/* Left Form: Delivery Address & Prescription */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            {/* Delivery details */}
            <div style={{ background: '#fff', border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 20, padding: 28, boxShadow: '0 2px 10px rgba(11, 63, 58, 0.04)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#eaf6f2', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <MapPin size={16} color="#0f766e" />
                </div>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: '#0b3f3a' }}>
                  Delivery details
                </h3>
              </div>
              <p style={{ margin: '0 0 20px 42px', fontSize: 12.5, color: '#52736d' }}>
                All fields are required unless marked optional.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <label htmlFor="pc-rx-name" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#0b3f3a', marginBottom: 6 }}>
                    Full name
                  </label>
                  <input
                    id="pc-rx-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={deliveryName}
                    onChange={e => setDeliveryName(e.target.value)}
                    style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 14, background: '#f8faf9', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="pc-rx-phone" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#0b3f3a', marginBottom: 6 }}>
                    Mobile number
                  </label>
                  <input
                    id="pc-rx-phone"
                    type="tel"
                    required
                    autoComplete="tel"
                    inputMode="tel"
                    value={deliveryPhone}
                    onChange={e => {
                      setDeliveryPhone(e.target.value);
                      if (phoneFromProfile) setPhoneFromProfile(false);
                    }}
                    placeholder="e.g. +91 98765 43210"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 14, background: '#f8faf9', boxSizing: 'border-box' }}
                  />
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: '#52736d' }}>
                    {phoneFromProfile
                      ? 'Pulled from your profile. Edit if you want courier updates on a different number.'
                      : "We'll send dispatch updates here and save it to your profile for next time."}
                  </p>
                </div>

                <div style={{ gridColumn: 'span 2' }}>
                  <label htmlFor="pc-rx-street" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#0b3f3a', marginBottom: 6 }}>
                    Street, flat number, landmark
                  </label>
                  <input
                    id="pc-rx-street"
                    type="text"
                    required
                    autoComplete="street-address"
                    value={deliveryStreet}
                    onChange={e => setDeliveryStreet(e.target.value)}
                    placeholder="Flat 301, Lakeview Apts, 12th Main Road"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 14, background: '#f8faf9', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="pc-rx-city" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#0b3f3a', marginBottom: 6 }}>
                    City
                  </label>
                  <input
                    id="pc-rx-city"
                    type="text"
                    required
                    autoComplete="address-level2"
                    value={deliveryCity}
                    onChange={e => setDeliveryCity(e.target.value)}
                    placeholder="Bengaluru"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 14, background: '#f8faf9', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="pc-rx-state" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#0b3f3a', marginBottom: 6 }}>
                    State
                  </label>
                  <input
                    id="pc-rx-state"
                    type="text"
                    required
                    autoComplete="address-level1"
                    value={deliveryState}
                    onChange={e => setDeliveryState(e.target.value)}
                    placeholder="Karnataka"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 14, background: '#f8faf9', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="pc-rx-pin" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#0b3f3a', marginBottom: 6 }}>
                    Pincode
                  </label>
                  <input
                    id="pc-rx-pin"
                    type="text"
                    required
                    autoComplete="postal-code"
                    inputMode="numeric"
                    value={deliveryPincode}
                    onChange={e => setDeliveryPincode(e.target.value)}
                    placeholder="560001"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 14, background: '#f8faf9', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label htmlFor="pc-rx-notes" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#0b3f3a', marginBottom: 6 }}>
                    Note for the courier (optional)
                  </label>
                  <input
                    id="pc-rx-notes"
                    type="text"
                    value={orderNotes}
                    onChange={e => setOrderNotes(e.target.value)}
                    placeholder="Leave at the security gate"
                    style={{ width: '100%', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 14, background: '#f8faf9', boxSizing: 'border-box' }}
                  />
                </div>
              </div>
            </div>

            {/* Prescription selection — only when the cart has Rx items */}
            {cart?.hasPrescriptionItems && (
              <div style={{ background: '#fff', border: '1px solid rgba(15, 23, 42, 0.09)', borderLeft: '3px solid #f59e0b', borderRadius: 16, padding: 24, boxShadow: '0 2px 10px rgba(11, 63, 58, 0.04)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FileText size={16} color="#b45309" />
                  </div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0b3f3a' }}>
                    Attach a signed prescription
                  </h3>
                </div>
                <p style={{ margin: '0 0 18px 42px', fontSize: 12.5, color: '#52736d' }}>
                  One or more items in your cart need a doctor's prescription.
                </p>

                {prescriptions.length === 0 ? (
                  <div style={{ background: '#f6faf8', padding: 16, borderRadius: 12, border: '1px solid rgba(15, 23, 42, 0.09)', fontSize: 13, color: '#0b3f3a' }}>
                    <p style={{ margin: '0 0 8px 0', fontWeight: 500 }}>
                      You don't have a signed prescription yet.
                    </p>
                    {SHOW_SANDBOX_UI && (
                      <p style={{ margin: '0 0 12px 0', fontSize: 12, color: '#52736d' }}>
                        Sandbox waiver is active, so you can also complete a test checkout below without one.
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('/book')}
                      style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer' }}
                    >
                      Book a consultation
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {prescriptions.map(rx => {
                      const isSelected = selectedPrescriptionId === rx.id;
                      return (
                        <div
                          key={rx.id}
                          onClick={() => setSelectedPrescriptionId(rx.id)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '14px 18px',
                            borderRadius: 12,
                            border: `1px solid ${isSelected ? '#0f766e' : 'rgba(15, 23, 42, 0.09)'}`,
                            background: isSelected ? '#f6faf8' : '#fff',
                            cursor: 'pointer',
                            transition: 'border-color 160ms ease, background-color 160ms ease',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${isSelected ? '#0f766e' : '#cbd5e1'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {isSelected && <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#0f766e' }} />}
                            </div>
                            <div>
                              <div style={{ fontSize: 14, fontWeight: 600, color: '#0b3f3a' }}>
                                Prescription #{rx.id.substring(0, 8).toUpperCase()}
                              </div>
                              <div style={{ fontSize: 12, color: '#52736d' }}>
                                Signed {rx.signedAt ? new Date(rx.signedAt).toLocaleDateString() : 'recently'}
                              </div>
                            </div>
                          </div>

                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#0f766e', fontSize: 12, fontWeight: 500 }}>
                            <CheckCircle2 size={14} /> Verified
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right column: order summary + pay */}
          <div style={{ position: 'sticky', top: 24 }}>
            <div style={{ background: '#fff', border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 20, padding: '28px 24px', boxShadow: '0 8px 24px rgba(11, 63, 58, 0.05)' }}>
              <h3 style={{ fontSize: 16, fontWeight: 600, color: '#0b3f3a', margin: '0 0 16px 0' }}>
                Your order ({cart?.totalItemsCount})
              </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 220, overflowY: 'auto', marginBottom: 20, paddingRight: 4 }}>
                {cart?.items.map(item => (
                  <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span style={{ fontWeight: 600, color: '#0f766e', flexShrink: 0 }}>{item.quantity}×</span>
                      <span style={{ color: '#0b3f3a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.medicineName}</span>
                    </div>
                    <span style={{ fontWeight: 500, color: '#0b3f3a', flexShrink: 0, marginLeft: 8 }}>{formatPrice(item.itemTotalPaise)}</span>
                  </div>
                ))}
              </div>

              <div style={{ borderTop: '1px solid rgba(15, 23, 42, 0.09)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, color: '#52736d' }}>
                  <span>Subtotal</span>
                  <span style={{ fontWeight: 500, color: '#0b3f3a' }}>{formatPrice(cart?.subtotalPaise)}</span>
                </div>

                {cart && cart.discountPaise > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, color: '#15803d' }}>
                    <span>Savings</span>
                    <span style={{ fontWeight: 500 }}>-{formatPrice(cart.discountPaise)}</span>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, color: '#52736d' }}>
                  <span>Delivery</span>
                  <span style={{ fontWeight: 500, color: cart?.deliveryFeePaise === 0 ? '#15803d' : '#0b3f3a' }}>
                    {cart?.deliveryFeePaise === 0 ? 'Free' : formatPrice(cart?.deliveryFeePaise)}
                  </span>
                </div>

                <div style={{ borderTop: '1px solid rgba(15, 23, 42, 0.09)', paddingTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: 15, fontWeight: 600, color: '#0b3f3a' }}>Total</span>
                  <span style={{ fontSize: 22, fontWeight: 700, color: '#0f766e', fontVariantNumeric: 'tabular-nums' }}>
                    {formatPrice(cart?.totalPaise)}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
                <button
                  type="submit"
                  disabled={submitting || (cart?.hasPrescriptionItems && prescriptions.length > 0 && !selectedPrescriptionId)}
                  style={{
                    width: '100%',
                    background: '#0f766e',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 12,
                    padding: '13px 18px',
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: submitting ? 'wait' : 'pointer',
                    opacity: submitting ? 0.9 : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={17} className="animate-spin" />
                      <span>Processing</span>
                    </>
                  ) : (
                    <>
                      <CreditCard size={17} />
                      <span>Pay {formatPrice(cart?.totalPaise)}</span>
                    </>
                  )}
                </button>

                {SHOW_SANDBOX_UI && (
                  <button
                    type="button"
                    onClick={(e) => handlePlaceOrder(e as any, true)}
                    disabled={submitting}
                    style={{
                      width: '100%',
                      background: 'transparent',
                      color: '#0b3f3a',
                      border: '1px dashed rgba(15, 23, 42, 0.24)',
                      borderRadius: 12,
                      padding: '11px 18px',
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: submitting ? 'wait' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                    title="Sandbox UI"
                  >
                    <Zap size={14} color="#0f766e" />
                    <span>Test payment (sandbox)</span>
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 12, color: '#52736d', textAlign: 'center' }}>
                <ShieldCheck size={14} color="#0f766e" /> Paid through Razorpay. Signature verified on our server.
              </div>
            </div>
          </div>
        </form>
      )}
    </PageTransition>
  );
};
