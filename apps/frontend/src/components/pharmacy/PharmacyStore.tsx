import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  ShoppingCart,
  Pill,
  AlertCircle,
  CheckCircle2,
  X,
  Plus,
  Minus,
  Loader2,
  ArrowRight,
  Info,
} from 'lucide-react';
import { PageTransition } from '../../motion/PageTransition';
import { fadeInUp } from '../../motion/presets';
import { pharmacyCommerceApi, authApi } from '../../services/api';
import type { Medicine, MedicineCategory, Cart } from '../../types';
import { getMedicineImage, MEDICINE_IMAGE_FALLBACK } from '../../utils/medicineImages';

export const PharmacyStore: React.FC = () => {
  const navigate = useNavigate();
  const currentUser = authApi.getSavedAuth().user;

  const [categories, setCategories] = useState<MedicineCategory[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [rxFilter, setRxFilter] = useState<'ALL' | 'OTC' | 'RX'>('ALL');

  // Detail Modal
  const [selectedMedicine, setSelectedMedicine] = useState<Medicine | null>(null);
  const [modalQty, setModalQty] = useState(1);

  // Cart State
  const [cart, setCart] = useState<Cart | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fetchCategories = async () => {
    try {
      const data = await pharmacyCommerceApi.getCategories();
      setCategories(data);
    } catch (err: any) {
      console.warn('Could not load categories:', err);
    }
  };

  const fetchMedicines = async () => {
    setLoading(true);
    setError(null);
    try {
      const reqRx = rxFilter === 'ALL' ? undefined : rxFilter === 'RX';
      const data = await pharmacyCommerceApi.getMedicines({
        categoryId: selectedCategory || undefined,
        search: searchQuery.trim() || undefined,
        requiresPrescription: reqRx,
        size: 50,
      });
      setMedicines(data.content || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load medicines from pharmacy catalog');
    } finally {
      setLoading(false);
    }
  };

  const refreshCart = async () => {
    if (!currentUser) return;
    try {
      const cartData = await pharmacyCommerceApi.getCart();
      setCart(cartData);
    } catch {
      // Guest or cart empty
    }
  };

  useEffect(() => {
    fetchCategories();
    refreshCart();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchMedicines();
    }, 250);
    return () => clearTimeout(timer);
  }, [selectedCategory, searchQuery, rxFilter]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleAddToCart = async (medicine: Medicine, qty: number = 1) => {
    if (!currentUser) {
      navigate(`/login?next=${encodeURIComponent('/store')}`);
      return;
    }

    setAddingId(medicine.id);
    try {
      const updated = await pharmacyCommerceApi.addToCart(medicine.id, qty);
      setCart(updated);
      showToast(`Added ${qty} × ${medicine.name} to cart`);
      if (selectedMedicine?.id === medicine.id) {
        setSelectedMedicine(null);
      }
    } catch (err: any) {
      showToast(`Error: ${err?.message || 'Failed to add item to cart'}`);
    } finally {
      setAddingId(null);
    }
  };

  const formatPrice = (paise?: number) => {
    if (!paise) return '₹0.00';
    return `₹${(paise / 100).toFixed(2)}`;
  };

  return (
    <PageTransition style={{ width: '100%', maxWidth: '1440px', margin: '32px auto', padding: '0 24px 80px', boxSizing: 'border-box' }}>
      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            style={{
              position: 'fixed',
              top: 24,
              right: 24,
              zIndex: 9999,
              background: '#ffffff',
              color: '#0b3f3a',
              padding: '12px 16px 12px 14px',
              borderRadius: 12,
              boxShadow: '0 16px 36px rgba(11, 63, 58, 0.16), 0 2px 6px rgba(15, 23, 42, 0.05)',
              border: '1px solid rgba(15, 23, 42, 0.09)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13.5,
              fontWeight: 500,
              maxWidth: 360,
            }}
          >
            <span
              aria-hidden="true"
              style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, background: '#0f766e' }}
            />
            <CheckCircle2 size={16} color="#0f766e" />
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pharmacy header — plain, same quiet voice as the rest of the site */}
      <motion.div
        {...fadeInUp}
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 24,
          flexWrap: 'wrap',
          marginBottom: 28,
          paddingBottom: 20,
          borderBottom: '1px solid rgba(15, 23, 42, 0.08)',
        }}
      >
        <div style={{ maxWidth: 560 }}>
          <h1
            className="font-serif"
            style={{
              fontSize: 32,
              fontWeight: 500,
              margin: '0 0 6px 0',
              letterSpacing: '-0.015em',
              lineHeight: 1.15,
              color: '#0b3f3a',
            }}
          >
            Pharmacy
          </h1>
          <p style={{ fontSize: 14, color: '#52736d', margin: 0, lineHeight: 1.5 }}>
            Order prescription and over-the-counter medicines. A pharmacist checks every prescription before dispatch.
          </p>
        </div>

        {cart && cart.totalItemsCount > 0 && (
          <button
            onClick={() => navigate('/cart')}
            style={{
              background: '#0f766e',
              color: '#ffffff',
              border: 'none',
              borderRadius: 9999,
              padding: '10px 18px',
              fontSize: 13.5,
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <ShoppingCart size={16} />
            <span>Cart ({cart.totalItemsCount})</span>
            <span
              style={{
                background: 'rgba(255, 255, 255, 0.18)',
                padding: '2px 8px',
                borderRadius: 9999,
                fontSize: 12,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatPrice(cart.totalPaise)}
            </span>
          </button>
        )}
      </motion.div>

      {/* Controls Bar: Search & Category Chips */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 28 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {/* Search Box */}
          <div style={{ flex: '1 1 320px', position: 'relative' }}>
            <Search
              size={18}
              style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: '#0f766e' }}
            />
            <input
              type="text"
              placeholder="Search by name, brand, or composition"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '14px 16px 14px 44px',
                borderRadius: 14,
                border: '1.5px solid rgba(15, 23, 42, 0.09)',
                background: '#fff',
                fontSize: 15,
                color: '#0b3f3a',
                outline: 'none',
                boxSizing: 'border-box',
                transition: 'border-color 0.2s',
              }}
              onFocus={e => (e.target.style.borderColor = 'rgba(15, 23, 42, 0.35)')}
              onBlur={e => (e.target.style.borderColor = 'rgba(15, 23, 42, 0.09)')}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                style={{ position: 'absolute', right: 14, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#8aa6a0' }}
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* Rx Filter Tabs */}
          <div style={{ display: 'flex', background: '#e0f0ec', padding: 4, borderRadius: 12, gap: 4 }}>
            <button
              onClick={() => setRxFilter('ALL')}
              style={{
                border: 'none',
                padding: '8px 16px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                background: rxFilter === 'ALL' ? '#fff' : 'transparent',
                color: rxFilter === 'ALL' ? '#0f766e' : '#5e7b76',
                boxShadow: rxFilter === 'ALL' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              All
            </button>
            <button
              onClick={() => setRxFilter('OTC')}
              style={{
                border: 'none',
                padding: '8px 16px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                background: rxFilter === 'OTC' ? '#fff' : 'transparent',
                color: rxFilter === 'OTC' ? '#0f766e' : '#5e7b76',
                boxShadow: rxFilter === 'OTC' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              OTC
            </button>
            <button
              onClick={() => setRxFilter('RX')}
              style={{
                border: 'none',
                padding: '8px 16px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                background: rxFilter === 'RX' ? '#fff' : 'transparent',
                color: rxFilter === 'RX' ? '#0f766e' : '#5e7b76',
                boxShadow: rxFilter === 'RX' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
              }}
            >
              Prescription
            </button>
          </div>
        </div>

        {/* Category Pills */}
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6 }}>
          <button
            onClick={() => setSelectedCategory(null)}
            style={{
              padding: '8px 16px',
              borderRadius: 999,
              border: '1px solid',
              borderColor: selectedCategory === null ? 'transparent' : 'rgba(15, 23, 42, 0.09)',
              background: selectedCategory === null ? '#0f766e' : '#fff',
              color: selectedCategory === null ? '#fff' : '#0b3f3a',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
            }}
          >
            All categories
          </button>
          {categories.map(cat => {
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(isSelected ? null : cat.id)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 999,
                  border: '1px solid',
                  borderColor: isSelected ? 'transparent' : 'rgba(15, 23, 42, 0.09)',
                  background: isSelected ? '#0f766e' : '#fff',
                  color: isSelected ? '#fff' : '#0b3f3a',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Medicines Grid */}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 300, gap: 12, color: '#0f766e' }}>
          <Loader2 className="animate-spin" size={28} />
          <span style={{ fontWeight: 500 }}>Loading the catalog</span>
        </div>
      ) : error ? (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 16, padding: 24, textAlign: 'center', color: '#991b1b' }}>
          <AlertCircle size={28} style={{ margin: '0 auto 8px' }} />
          <h3 style={{ margin: '0 0 6px 0', fontSize: 16 }}>Unable to load catalog</h3>
          <p style={{ margin: 0, fontSize: 14 }}>{error}</p>
        </div>
      ) : medicines.length === 0 ? (
        <div style={{ background: '#fff', border: '1px solid rgba(15, 23, 42, 0.09)', borderRadius: 20, padding: 48, textAlign: 'center', color: '#5e7b76' }}>
          <Pill size={40} color="#0f766e" style={{ margin: '0 auto 12px', opacity: 0.6 }} />
          <h3 style={{ margin: '0 0 8px 0', fontSize: 18, color: '#0b3f3a' }}>No medicines found</h3>
          <p style={{ margin: '0 0 16px 0', fontSize: 14 }}>Try adjusting your search query or selecting a different category.</p>
          <button
            onClick={() => { setSearchQuery(''); setSelectedCategory(null); setRxFilter('ALL'); }}
            style={{ background: '#0f766e', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 20 }}>
          {medicines.map(med => {
            const hasDiscount = med.discountedPricePaise && med.discountedPricePaise < med.pricePaise;
            const effectivePrice = hasDiscount ? med.discountedPricePaise! : med.pricePaise;
            const isOutOfStock = med.stockQuantity <= 0;
            const isAdding = addingId === med.id;

            return (
              <motion.div
                key={med.id}
                whileHover={{ y: -4 }}
                transition={{ duration: 0.2 }}
                style={{
                  background: '#fff',
                  border: '1px solid rgba(15, 23, 42, 0.09)',
                  borderRadius: 18,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  boxShadow: '0 4px 12px rgba(11, 63, 58, 0.04)',
                }}
              >
                {/* Image & Badges */}
                <div style={{ position: 'relative', width: '100%', height: 160, background: '#f4faf8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <img
                    src={getMedicineImage(med.name, med.imageUrl)}
                    alt={med.name}
                    loading="lazy"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    onError={e => { (e.currentTarget as HTMLImageElement).src = MEDICINE_IMAGE_FALLBACK; }}
                  />

                  <div style={{ position: 'absolute', top: 10, left: 10, display: 'flex', gap: 6 }}>
                    {med.requiresPrescription ? (
                      <span style={{ background: '#ffffff', color: '#b45309', fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 9999, border: '1px solid rgba(180, 83, 9, 0.2)' }}>
                        Prescription
                      </span>
                    ) : (
                      <span style={{ background: '#ffffff', color: '#0f766e', fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 9999, border: '1px solid rgba(15, 118, 110, 0.2)' }}>
                        OTC
                      </span>
                    )}
                  </div>

                  <div style={{ position: 'absolute', top: 10, right: 10 }}>
                    {isOutOfStock ? (
                      <span style={{ background: '#ffffff', color: '#991b1b', fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 9999, border: '1px solid rgba(153, 27, 27, 0.2)' }}>
                        Out of stock
                      </span>
                    ) : med.stockQuantity < 10 ? (
                      <span style={{ background: '#ffffff', color: '#92400e', fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 9999, border: '1px solid rgba(146, 64, 14, 0.2)' }}>
                        {med.stockQuantity} left
                      </span>
                    ) : null}
                  </div>
                </div>

                <div style={{ padding: '14px 18px 16px', display: 'flex', flexDirection: 'column', flex: 1 }}>
                  <span style={{ fontSize: 12, fontWeight: 500, color: '#52736d', marginBottom: 6 }}>
                    {med.categoryName || 'General health'}
                  </span>

                  <h3
                    onClick={() => { setSelectedMedicine(med); setModalQty(1); }}
                    style={{ fontSize: 15, fontWeight: 600, color: '#0b3f3a', margin: '0 0 4px 0', cursor: 'pointer', lineHeight: 1.3 }}
                  >
                    {med.name}
                  </h3>

                  <p style={{ fontSize: 12.5, color: '#52736d', margin: '0 0 8px 0' }}>
                    {med.manufacturer}
                  </p>

                  {med.composition && (
                    <p style={{ fontSize: 12, color: '#7a9691', margin: '0 0 14px 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {med.composition}
                    </p>
                  )}

                  <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid rgba(15, 23, 42, 0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                        <span style={{ fontSize: 17, fontWeight: 600, color: '#0b3f3a', fontVariantNumeric: 'tabular-nums' }}>
                          {formatPrice(effectivePrice)}
                        </span>
                        {hasDiscount && (
                          <span style={{ fontSize: 12.5, color: '#8aa6a0', textDecoration: 'line-through', fontVariantNumeric: 'tabular-nums' }}>
                            {formatPrice(med.pricePaise)}
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: 11, color: '#8aa39d' }}>Tax included</span>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        onClick={() => { setSelectedMedicine(med); setModalQty(1); }}
                        title="View details"
                        aria-label="View details"
                        style={{
                          background: 'transparent',
                          border: '1px solid rgba(15, 23, 42, 0.09)',
                          color: '#0f766e',
                          borderRadius: 9999,
                          padding: 8,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Info size={15} />
                      </button>

                      <button
                        onClick={() => handleAddToCart(med, 1)}
                        disabled={isOutOfStock || isAdding}
                        style={{
                          background: isOutOfStock ? '#e2e8f0' : '#0f766e',
                          color: isOutOfStock ? '#94a3b8' : '#fff',
                          border: 'none',
                          borderRadius: 9999,
                          padding: '7px 14px',
                          fontSize: 13,
                          fontWeight: 500,
                          cursor: isOutOfStock ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        {isAdding ? <Loader2 size={14} className="animate-spin" /> : <ShoppingCart size={14} />}
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Floating Bottom Cart Bar (if items in cart) */}
      <AnimatePresence>
        {cart && cart.totalItemsCount > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 30 }}
            style={{
              position: 'fixed',
              bottom: 24,
              left: '50%',
              transform: 'translateX(-50%)',
              background: '#ffffff',
              color: '#0b3f3a',
              padding: '10px 10px 10px 18px',
              borderRadius: 9999,
              boxShadow: '0 16px 36px rgba(11, 63, 58, 0.18), 0 2px 6px rgba(15, 23, 42, 0.05)',
              border: '1px solid rgba(15, 23, 42, 0.09)',
              display: 'flex',
              alignItems: 'center',
              gap: 20,
              zIndex: 900,
              maxWidth: 480,
              width: 'min(90%, 480px)',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ background: '#eaf6f2', width: 32, height: 32, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ShoppingCart size={15} color="#0f766e" />
              </div>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                  {cart.totalItemsCount} {cart.totalItemsCount === 1 ? 'item' : 'items'}
                </div>
                <div style={{ fontSize: 12, color: '#52736d', fontVariantNumeric: 'tabular-nums' }}>
                  {formatPrice(cart.totalPaise)}
                </div>
              </div>
            </div>

            <button
              onClick={() => navigate('/cart')}
              style={{
                background: '#0f766e',
                color: '#ffffff',
                border: 'none',
                borderRadius: 9999,
                padding: '9px 18px',
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span>View cart</span>
              <ArrowRight size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Comprehensive Medicine Detail Modal */}
      <AnimatePresence>
        {selectedMedicine && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              backdropFilter: 'blur(4px)',
              zIndex: 1000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
              overflowY: 'auto',
            }}
            onClick={() => setSelectedMedicine(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              style={{
                background: '#fff',
                borderRadius: 24,
                width: '100%',
                maxWidth: 680,
                maxHeight: '90dvh',
                overflowY: 'auto',
                margin: 'auto',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                position: 'relative',
              }}
              onClick={e => e.stopPropagation()}
            >
              <button
                onClick={() => setSelectedMedicine(null)}
                style={{
                  position: 'absolute',
                  top: 18,
                  right: 18,
                  background: '#f0fdfa',
                  border: 'none',
                  borderRadius: '50%',
                  width: 36,
                  height: 36,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: '#0f766e',
                  zIndex: 2,
                }}
              >
                <X size={20} />
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
                {/* Image Side */}
                <div style={{ background: '#f4faf8', padding: 32, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <img
                    src={getMedicineImage(selectedMedicine.name, selectedMedicine.imageUrl)}
                    alt={selectedMedicine.name}
                    style={{ width: '100%', maxHeight: 260, objectFit: 'cover', borderRadius: 16 }}
                    onError={e => { (e.currentTarget as HTMLImageElement).src = MEDICINE_IMAGE_FALLBACK; }}
                  />
                </div>

                <div style={{ padding: '28px 28px 32px', display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                    {selectedMedicine.requiresPrescription ? (
                      <span style={{ background: '#fef3c7', color: '#92400e', fontSize: 12, fontWeight: 500, padding: '3px 10px', borderRadius: 9999 }}>
                        Prescription
                      </span>
                    ) : (
                      <span style={{ background: '#eaf6f2', color: '#0f766e', fontSize: 12, fontWeight: 500, padding: '3px 10px', borderRadius: 9999 }}>
                        OTC
                      </span>
                    )}
                    {selectedMedicine.categoryName && (
                      <span style={{ background: '#f1f5f9', color: '#475569', fontSize: 12, fontWeight: 500, padding: '3px 10px', borderRadius: 9999 }}>
                        {selectedMedicine.categoryName}
                      </span>
                    )}
                  </div>

                  <h2 style={{ fontSize: 22, fontWeight: 600, color: '#0b3f3a', margin: '0 0 4px 0', lineHeight: 1.3 }}>
                    {selectedMedicine.name}
                  </h2>
                  <p style={{ fontSize: 13.5, color: '#52736d', margin: '0 0 18px 0' }}>
                    By {selectedMedicine.manufacturer}
                  </p>

                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 22 }}>
                    <span style={{ fontSize: 24, fontWeight: 600, color: '#0b3f3a', fontVariantNumeric: 'tabular-nums' }}>
                      {formatPrice(selectedMedicine.discountedPricePaise || selectedMedicine.pricePaise)}
                    </span>
                    {selectedMedicine.discountedPricePaise && selectedMedicine.discountedPricePaise < selectedMedicine.pricePaise && (
                      <span style={{ fontSize: 14, color: '#8aa6a0', textDecoration: 'line-through', fontVariantNumeric: 'tabular-nums' }}>
                        {formatPrice(selectedMedicine.pricePaise)}
                      </span>
                    )}
                    <span style={{ fontSize: 12, color: '#52736d' }}>
                      {selectedMedicine.stockQuantity > 0 ? `${selectedMedicine.stockQuantity} in stock` : 'Out of stock'}
                    </span>
                  </div>

                  {/* Quantity & Add */}
                  <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 24 }}>
                    <div style={{ display: 'flex', alignItems: 'center', border: '1.5px solid rgba(15, 23, 42, 0.09)', borderRadius: 12, background: '#f4faf8' }}>
                      <button
                        onClick={() => setModalQty(Math.max(1, modalQty - 1))}
                        disabled={modalQty <= 1}
                        style={{ border: 'none', background: 'none', padding: '8px 12px', cursor: 'pointer', color: '#0f766e' }}
                      >
                        <Minus size={16} />
                      </button>
                      <span style={{ padding: '0 8px', fontWeight: 700, fontSize: 15, color: '#0b3f3a' }}>
                        {modalQty}
                      </span>
                      <button
                        onClick={() => setModalQty(Math.min(selectedMedicine.stockQuantity, modalQty + 1))}
                        disabled={modalQty >= selectedMedicine.stockQuantity}
                        style={{ border: 'none', background: 'none', padding: '8px 12px', cursor: 'pointer', color: '#0f766e' }}
                      >
                        <Plus size={16} />
                      </button>
                    </div>

                    <button
                      onClick={() => handleAddToCart(selectedMedicine, modalQty)}
                      disabled={selectedMedicine.stockQuantity <= 0 || addingId === selectedMedicine.id}
                      style={{
                        flex: 1,
                        background: selectedMedicine.stockQuantity <= 0 ? '#cbd5e1' : '#0f766e',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 12,
                        padding: '11px 20px',
                        fontSize: 14,
                        fontWeight: 500,
                        cursor: selectedMedicine.stockQuantity <= 0 ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                      }}
                    >
                      {addingId === selectedMedicine.id ? <Loader2 size={16} className="animate-spin" /> : <ShoppingCart size={16} />}
                      <span>Add to cart · {formatPrice((selectedMedicine.discountedPricePaise || selectedMedicine.pricePaise) * modalQty)}</span>
                    </button>
                  </div>

                  <div style={{ borderTop: '1px solid rgba(15, 23, 42, 0.08)', paddingTop: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {selectedMedicine.composition && (
                      <div>
                        <h4 style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a', margin: '0 0 4px 0' }}>
                          Composition
                        </h4>
                        <p style={{ fontSize: 13, color: '#475569', margin: 0, lineHeight: 1.55 }}>
                          {selectedMedicine.composition}
                        </p>
                      </div>
                    )}

                    {selectedMedicine.description && (
                      <div>
                        <h4 style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a', margin: '0 0 4px 0' }}>
                          What it does
                        </h4>
                        <p style={{ fontSize: 13, color: '#475569', margin: 0, lineHeight: 1.55 }}>
                          {selectedMedicine.description}
                        </p>
                      </div>
                    )}

                    {selectedMedicine.dosageInformation && (
                      <div>
                        <h4 style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a', margin: '0 0 4px 0' }}>
                          Dosage
                        </h4>
                        <p style={{ fontSize: 13, color: '#475569', margin: 0, lineHeight: 1.55 }}>
                          {selectedMedicine.dosageInformation}
                        </p>
                      </div>
                    )}

                    {selectedMedicine.usageInstructions && (
                      <div>
                        <h4 style={{ fontSize: 13, fontWeight: 600, color: '#0b3f3a', margin: '0 0 4px 0' }}>
                          How to use
                        </h4>
                        <p style={{ fontSize: 13, color: '#475569', margin: 0, lineHeight: 1.55 }}>
                          {selectedMedicine.usageInstructions}
                        </p>
                      </div>
                    )}

                    <div style={{ background: '#f6faf8', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(15, 23, 42, 0.08)', fontSize: 12, color: '#52736d', lineHeight: 1.5 }}>
                      This is product information, not medical advice. Follow the dosage your clinician prescribed.
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </PageTransition>
  );
};

