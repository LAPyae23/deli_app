'use client';

import SessionGuard from '@/components/SessionGuard';

import { useT } from '@/lib/i18n';
import LanguageToggle from '@/components/LanguageToggle';
import PushOptIn from '@/components/PushOptIn';
import { DEFAULT_DELIVERY_FEE_KS } from '@/lib/orderPricing';
import React, { useState, useEffect, useRef } from 'react';
import { Home, ShoppingCart, ClipboardList, LogOut, ChevronLeft, ChevronRight, User } from 'lucide-react';
import { toast } from 'sonner';
import AppLogo from '@/components/ui/AppLogo';
import CustomerTopbar from '@/components/CustomerTopbar';
import ThemeToggle from '@/components/ThemeToggle';
import LiveOrderTracker from './components/LiveOrderTracker';
import RestaurantGrid from './components/RestaurantGrid';
import RestaurantMenu from './components/RestaurantMenu';
import OrderHistory from './components/OrderHistory';
import CartPanel from './components/CartPanel';
import OrderConfirmationScreen from './components/OrderConfirmationScreen';
import AddressPickerModal, { type PickedAddress } from './components/AddressPickerModal';
import CustomerProfile from './components/CustomerProfile';
import AIRecommendations, { type AiLane } from './components/AIRecommendations';
import ForYou from './components/ForYou';
import DiscoverHeader from './components/DiscoverHeader';
import { useRouter } from 'next/navigation';
import type { CartItem, DeliveryAddressInfo, OrderTotals, Restaurant } from './types';

type CustomerTab = 'discover' | 'orders' | 'cart' | 'profile';

const CART_STORAGE_KEY = 'fooddash-customer-cart';

type CustomerUser = {
  firstName: string;
  lastName: string;
  profileImage: string;
};

function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'Customer', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

/** No address yet: the customer must pick one on the map before checkout. */
const DEFAULT_DELIVERY: DeliveryAddressInfo = {
  label: '',
  address: '',
  detail: '',
};

const DEFAULT_SAVED_ADDRESSES: DeliveryAddressInfo[] = [];

interface TabContentProps {
  activeTab: CustomerTab;
  selectedRestaurant: Restaurant | null;
  onSelectRestaurant: (restaurant: Restaurant) => void;
  onBackFromMenu: () => void;
  cartItems: CartItem[];
  updateQty: (id: string, delta: number) => void;
  removeItem: (id: string) => void;
  addToCart: (item: Omit<CartItem, 'quantity'> & { quantity: number }) => void;
  onGoDiscover: () => void;
  onGoCart: () => void;
  deliveryAddress: DeliveryAddressInfo;
  onDeliveryAddressChange: (address: DeliveryAddressInfo) => void;
  savedAddresses: DeliveryAddressInfo[];
  onAddSavedAddress: (address: DeliveryAddressInfo) => void;
  onRemoveSavedAddress: (address: DeliveryAddressInfo) => void;
  onSelectSavedAddress: (address: DeliveryAddressInfo) => void;
  removePurchasedItems: (ids: string[]) => void;
  showOrderConfirmation: boolean;
  orderTotals: OrderTotals | null;
  confirmationItems: CartItem[];
  onConfirmOrder: (totals: OrderTotals) => void;
  onBackFromConfirmation: () => void;
  onOrderSuccess: (orderId: string) => void;
  onProfileUpdate: (userData: CustomerUser) => void;
  activeOrderId: string | null;
  onClearActiveOrder: () => void;
  onRateRestaurant: (restaurantName: string) => void;
  searchQuery: string;
  onOpenAiPicks: (lane: AiLane) => void;
}

function CustomerTabContent({
  activeTab,
  selectedRestaurant,
  onSelectRestaurant,
  onBackFromMenu,
  cartItems,
  updateQty,
  removeItem,
  addToCart,
  onGoDiscover,
  onGoCart,
  deliveryAddress,
  onDeliveryAddressChange,
  savedAddresses,
  onAddSavedAddress,
  onRemoveSavedAddress,
  onSelectSavedAddress,
  removePurchasedItems,
  showOrderConfirmation,
  orderTotals,
  confirmationItems,
  onConfirmOrder,
  onBackFromConfirmation,
  onOrderSuccess,
  onProfileUpdate,
  activeOrderId,
  onClearActiveOrder,
  onRateRestaurant,
  searchQuery,
  onOpenAiPicks,
}: TabContentProps) {
  const [addressPickerOpen, setAddressPickerOpen] = useState(false);

  const restaurantName =
    selectedRestaurant?.name || cartItems.find((i) => i.restaurantName)?.restaurantName;

  const cartPanel = (
    <CartPanel
      items={cartItems}
      updateQty={updateQty}
      removeItem={removeItem}
      removePurchasedItems={removePurchasedItems}
      addToCart={addToCart}
      restaurantName={restaurantName}
      deliveryAddress={deliveryAddress}
      savedAddresses={savedAddresses}
      onDeliveryAddressChange={onDeliveryAddressChange}
      onOpenAddressPicker={() => setAddressPickerOpen(true)}
      onBack={onGoDiscover}
      onGoDiscover={onGoDiscover}
      onOrderSuccess={onOrderSuccess}
    />
  );

  // Step 2–4: dedicated invoice / confirmation screen
  if (showOrderConfirmation && orderTotals) {
    return (
      <OrderConfirmationScreen
        items={confirmationItems}
        totals={orderTotals}
        deliveryAddress={deliveryAddress}
        onDeliveryAddressChange={onDeliveryAddressChange}
        savedAddresses={savedAddresses}
        restaurantName={restaurantName}
        onBack={onBackFromConfirmation}
        onOrderSuccess={onOrderSuccess}
      />
    );
  }

  const handlePickerConfirm = (picked: PickedAddress) => {
    const next: DeliveryAddressInfo = {
      label: picked.label,
      address: picked.address,
      detail: 'Yangon, Myanmar',
      lat: picked.lat,
      lng: picked.lng,
    };
    onAddSavedAddress(next);
    onDeliveryAddressChange(next);
  };

  switch (activeTab) {
    case 'discover':
      if (selectedRestaurant) {
        return (
          <div className="flex flex-col lg:flex-row gap-0 min-w-0 flex-1 -m-4 sm:-m-6 xl:-m-8">
            <div className="flex-1 min-w-0 p-4 sm:p-6 xl:p-8">
              <RestaurantMenu
                restaurant={selectedRestaurant}
                onBack={onBackFromMenu}
                onAddToCart={addToCart}
              />
            </div>
            <div className="hidden shrink-0 lg:block lg:w-[22rem] xl:w-96">{cartPanel}</div>
          </div>
        );
      }
      return (
        <>
          {activeOrderId && (
            <LiveOrderTracker
              activeOrderId={activeOrderId}
              onDismiss={onClearActiveOrder}
            />
          )}
          {/* While searching, show results first instead of the usual sections. */}
          {!searchQuery.trim() && (
            <>
              <DiscoverHeader />
              <PushOptInT />
              <AIRecommendations
                compactEntry
                onOpenLane={onOpenAiPicks}
                township={townshipFromAddress(deliveryAddress?.address)}
              />
              <ForYou onSelectRestaurant={onSelectRestaurant} />
            </>
          )}
          <RestaurantGrid
            onSelectRestaurant={onSelectRestaurant}
            deliveryAddress={deliveryAddress}
            searchQuery={searchQuery}
          />
        </>
      );
    case 'orders':
      return <OrderHistory onRateRestaurant={onRateRestaurant} />;
    case 'cart':
      return (
        <div className="mx-auto flex w-full min-w-0 max-w-lg flex-col items-stretch lg:max-w-3xl lg:overflow-hidden lg:rounded-2xl lg:border lg:border-border lg:shadow-sm">
          {cartPanel}
        </div>
      );
    case 'profile':
      return (
        <>
          <CustomerProfile
            deliveryAddress={deliveryAddress}
            savedAddresses={savedAddresses}
            onSelectSavedAddress={onSelectSavedAddress}
            onRemoveSavedAddress={onRemoveSavedAddress}
            onOpenAddressPicker={() => setAddressPickerOpen(true)}
            onProfileUpdate={onProfileUpdate}
          />
          <AddressPickerModal
            isOpen={addressPickerOpen}
            onClose={() => setAddressPickerOpen(false)}
            onConfirm={handlePickerConfirm}
            initialPosition={
              deliveryAddress.lat && deliveryAddress.lng
                ? { lat: deliveryAddress.lat, lng: deliveryAddress.lng }
                : undefined
            }
          />
        </>
      );
    default:
      return null;
  }
}

/** "96815 Virginia Station, Hlaing Township" → "Hlaing" (used for "Trending in …"). */
function townshipFromAddress(address?: string) {
  const m = String(address || '').match(/([A-Za-z][A-Za-z ]*?)\s+Township/i);
  return m ? m[1].trim().split(/,\s*/).pop()?.trim() : undefined;
}

function PushOptInT() {
  const { t } = useT();
  return <PushOptIn message={t('push.customer')} className="mb-6" />;
}

export default function CustomerDashboardPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<CustomerTab>('discover');
  const [collapsed, setCollapsed] = useState(false);
  const { t } = useT();
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);
  // Opening a restaurant (or going back) starts at the top, not where the list was scrolled.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    document.querySelectorAll('main').forEach((el) => el.scrollTo({ top: 0 }));
  }, [selectedRestaurant?.id]);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState<DeliveryAddressInfo>(DEFAULT_DELIVERY);
  const [savedAddresses, setSavedAddresses] = useState<DeliveryAddressInfo[]>(DEFAULT_SAVED_ADDRESSES);
  const [showOrderConfirmation, setShowOrderConfirmation] = useState(false);
  const [orderTotals, setOrderTotals] = useState<OrderTotals | null>(null);
  const [confirmationItems, setConfirmationItems] = useState<CartItem[]>([]);
  const [customerUser, setCustomerUser] = useState<CustomerUser>({
    firstName: 'Customer',
    lastName: '',
    profileImage: '',
  });
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  /** An active order whose tracker the customer closed; shown as a pill to reopen it. */
  const [minimizedOrderId, setMinimizedOrderId] = useState<string | null>(null);

  useEffect(() => {
    const onTrack = (event: Event) => {
      const id = String((event as CustomEvent<string>).detail || '');
      if (!id) return;
      setActiveOrderId(id);
      setMinimizedOrderId(null);
      setActiveTab('discover');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('fooddash:track-order', onTrack);
    return () => window.removeEventListener('fooddash:track-order', onTrack);
  }, []);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const role = localStorage.getItem('fooddash_session_role');
    if (role !== 'CUSTOMER') {
      window.location.href = '/';
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function restoreActiveOrder() {
      const customerId = localStorage.getItem('fooddash_session_id') || '';
      if (!customerId) return;

      try {
        const res = await fetch(
          `/api/orders?customerId=${encodeURIComponent(customerId)}&limit=10`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok || !data.success || cancelled) return;

        const orders = Array.isArray(data.orders) ? data.orders : [];
        const active = orders.find((raw: Record<string, unknown>) => {
          const status = String(raw.status || '').toUpperCase();
          return (
            status === 'PENDING' ||
            status === 'PLACED' ||
            status === 'PREPARING' ||
            status === 'READY' ||
            status === 'OUT_FOR_DELIVERY'
          );
        });

        const orderId = active ? String(active._id ?? active.id ?? '') : '';
        if (!cancelled && orderId) {
          setActiveOrderId(orderId);
        }
      } catch (error) {
        console.warn('Failed to restore active order', error);
      }
    }

    restoreActiveOrder();
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate cart from localStorage once on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CartItem[];
        if (Array.isArray(parsed)) setCartItems(parsed);
      }
    } catch {
      // ignore corrupt storage
    } finally {
      setCartHydrated(true);
    }
  }, []);

  // Load customer profile for topbar + saved addresses
  useEffect(() => {
    let cancelled = false;

    async function loadCustomerUser() {
      try {
        const sessionId = localStorage.getItem('fooddash_session_id');
        if (!sessionId) return;

        const res = await fetch(
          `/api/customer/profile?customerId=${encodeURIComponent(sessionId)}`
        );
        const data = await res.json();
        if (!res.ok || !data.success || !data.profile || cancelled) return;

        const { firstName, lastName } = splitFullName(data.profile.name || 'Customer');
        setCustomerUser({
          firstName,
          lastName,
          profileImage: data.profile.profileImage || '',
        });

        const dbAddresses = Array.isArray(data.profile.savedAddresses)
          ? (data.profile.savedAddresses as DeliveryAddressInfo[]).filter(
              (a) => a && typeof a.address === 'string' && a.address.trim().length > 0
            )
          : [];

        if (dbAddresses.length > 0) {
          setSavedAddresses(dbAddresses);
          setDeliveryAddress(dbAddresses[0]);
        }
      } catch (error) {
        console.warn(error);
      }
    }

    loadCustomerUser();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist cart whenever it changes (after hydration)
  useEffect(() => {
    if (!cartHydrated) return;
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // storage full / private mode
    }
  }, [cartItems, cartHydrated]);

  const cartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);

  const updateQty = (id: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((i) => (i.id === id ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i))
        .filter((i) => i.quantity > 0)
    );
  };

  const removeItem = (id: string) => {
    setCartItems((prev) => prev.filter((i) => i.id !== id));
  };

  const addToCart = (item: Omit<CartItem, 'quantity'> & { quantity: number }) => {
    setCartItems((prev) => {
      const existing = prev.find((i) => i.id === item.id);
      if (existing) {
        return prev.map((i) =>
          i.id === item.id ? { ...i, quantity: i.quantity + item.quantity } : i
        );
      }
      return [...prev, item];
    });
    setActiveTab('cart');
    setShowOrderConfirmation(false);
  };

  // Items added from elsewhere (voice order) arrive as a window event.
  useEffect(() => {
    const onAdd = (event: Event) => {
      const items = (event as CustomEvent<Array<Omit<CartItem, 'quantity'> & { quantity: number }>>).detail;
      if (!Array.isArray(items)) return;
      items.forEach((item) => addToCart(item));
    };
    window.addEventListener('fooddash:add-to-cart', onAdd);
    return () => window.removeEventListener('fooddash:add-to-cart', onAdd);
    // addToCart only uses state setters, so the first one is fine to keep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearCart = () => {
    setCartItems([]);
  };

  const removePurchasedItems = (ids: string[]) => {
    setCartItems((prev) => prev.filter((i) => !ids.includes(i.id)));
  };

  const handleConfirmOrder = (totals: OrderTotals) => {
    setConfirmationItems([...cartItems]);
    setOrderTotals(totals);
    setShowOrderConfirmation(true);
  };

  const handleBackFromConfirmation = () => {
    setShowOrderConfirmation(false);
  };

  const handleOrderSuccess = (orderId: string) => {
    clearCart();
    try {
      localStorage.removeItem(CART_STORAGE_KEY);
    } catch {
      // ignore
    }
    setShowOrderConfirmation(false);
    setOrderTotals(null);
    setConfirmationItems([]);
    setSelectedRestaurant(null);
    if (orderId) {
      setActiveOrderId(orderId);
    }
    setActiveTab('discover');
  };

  const handleAddSavedAddress = async (address: DeliveryAddressInfo) => {
    const updatedAddresses = (() => {
      const sameCoords = savedAddresses.findIndex(
        (a) => a.lat === address.lat && a.lng === address.lng
      );
      if (sameCoords >= 0) {
        return savedAddresses.map((a, i) => (i === sameCoords ? address : a));
      }

      // Replace existing entry with the same custom label (e.g. Home / Work)
      const sameLabel = savedAddresses.findIndex(
        (a) => a.label.trim().toLowerCase() === address.label.trim().toLowerCase()
      );
      if (sameLabel >= 0) {
        return savedAddresses.map((a, i) => (i === sameLabel ? address : a));
      }

      return [...savedAddresses, address];
    })();

    setSavedAddresses(updatedAddresses);
    setDeliveryAddress(address);

    try {
      const sessionId = localStorage.getItem('fooddash_session_id');
      if (!sessionId) {
        toast.error('Address saved locally — please sign in again to sync');
        return;
      }

      const res = await fetch('/api/customer/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: sessionId,
          savedAddresses: updatedAddresses,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save address');
      }
      toast.success(`Saved “${address.label}”`);
    } catch (error) {
      console.warn(error);
      toast.error('Address saved locally, but failed to sync to cloud');
    }
  };

  const handleRemoveSavedAddress = async (address: DeliveryAddressInfo) => {
    const updatedAddresses = savedAddresses.filter(
      (a) =>
        !(
          a.label === address.label &&
          a.lat === address.lat &&
          a.lng === address.lng
        )
    );
    setSavedAddresses(updatedAddresses);

    if (
      deliveryAddress.label === address.label &&
      deliveryAddress.lat === address.lat &&
      deliveryAddress.lng === address.lng
    ) {
      setDeliveryAddress(updatedAddresses[0] || DEFAULT_DELIVERY);
    }

    try {
      const sessionId = localStorage.getItem('fooddash_session_id');
      if (!sessionId) return;

      const res = await fetch('/api/customer/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: sessionId,
          savedAddresses: updatedAddresses,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to remove address');
      }
      toast.success(`Removed “${address.label}”`);
    } catch (error) {
      console.warn(error);
      toast.error('Failed to sync address removal');
    }
  };

  const navItems: {
    key: string;
    tab: CustomerTab;
    icon: React.ElementType;
    label: string;
    badge: string | null;
  }[] = [
    { key: 'nav-home', tab: 'discover', icon: Home, label: t('nav.discover'), badge: null },
    { key: 'nav-orders', tab: 'orders', icon: ClipboardList, label: t('nav.orders'), badge: null },
    {
      key: 'nav-cart',
      tab: 'cart',
      icon: ShoppingCart,
      label: t('nav.cart'),
      badge: cartCount > 0 ? String(cartCount) : null,
    },
    { key: 'nav-profile', tab: 'profile', icon: User, label: t('nav.profile'), badge: null },
  ];

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    openByNameRef.current = (name: string) => {
      if (name) void handleRateRestaurant(name);
    };
  });

  const handleTabChange = (tab: CustomerTab) => {
    setActiveTab(tab);
    setShowOrderConfirmation(false);
    if (tab !== 'discover' && tab !== 'cart') {
      setSelectedRestaurant(null);
    }
  };

  // AI Picks cards (here or on the AI Picks page) ask to open a restaurant by name.
  const openByNameRef = useRef<(name: string) => void>(() => {});
  useEffect(() => {
    const onOpen = (e: Event) => openByNameRef.current(String((e as CustomEvent<string>).detail || ''));
    window.addEventListener('fooddash:open-restaurant', onOpen);
    const fromUrl = new URLSearchParams(window.location.search).get('restaurant');
    if (fromUrl) {
      window.history.replaceState(null, '', '/customer-dashboard');
      setTimeout(() => openByNameRef.current(fromUrl), 300);
    }
    return () => window.removeEventListener('fooddash:open-restaurant', onOpen);
  }, []);

  const handleRateRestaurant = async (restaurantName: string) => {
    try {
      const res = await fetch('/api/restaurants');
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load restaurants');

      const profiles = Array.isArray(data.restaurants) ? data.restaurants : [];
      const match = profiles.find(
        (p: { restaurantName?: string }) => p.restaurantName === restaurantName
      );

      if (!match) {
        toast.error(`Could not find ${restaurantName}. Open it from Discover to leave a review.`);
        setActiveTab('discover');
        setSelectedRestaurant(null);
        return;
      }

      const restaurant: Restaurant = {
        id: match.restaurantId || restaurantName,
        name: match.restaurantName || restaurantName,
        cuisine: match.description?.trim() || match.address || 'Local restaurant',
        rating: Number(match.rating) > 0 ? Number(match.rating) : null,
        reviews: Number(match.reviews) || 0,
        deliveryTime: '20-35 min',
        deliveryFee: DEFAULT_DELIVERY_FEE_KS,
        minOrder: 0,
        image: match.coverImage || match.logoImage || '/assets/images/no_image.png',
        imageAlt: `${match.restaurantName || restaurantName} cover photo`,
        logoImage: match.logoImage || '',
        coverImage: match.coverImage || '',
        tags: [],
        isOpen: true,
        discount: null,
      };

      setShowOrderConfirmation(false);
      setActiveTab('discover');
      setSelectedRestaurant(restaurant);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to open restaurant');
    }
  };

  return (
    <div className="flex min-h-screen bg-background">
      <SessionGuard role="CUSTOMER" />
      <aside
        className={`hidden md:flex flex-col bg-card border-r border-border transition-all duration-300 ease-in-out ${
          collapsed ? 'w-16' : 'w-60'
        } min-h-screen relative flex-shrink-0`}
      >
        <div
          className={`flex items-center border-b border-border h-16 px-4 ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!collapsed && (
            <div className="flex items-center gap-2">
              <AppLogo size={28} />
              <span className="font-bold text-base tracking-tight">FoodDash</span>
            </div>
          )}
          {collapsed && <AppLogo size={28} />}
          <button
            onClick={() => setCollapsed((p) => !p)}
            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto scrollbar-hide">
          {!collapsed && <p className="section-label px-3 mb-2 mt-1">{t('nav.menu')}</p>}
          {navItems.map((item) => {
            const isActive = activeTab === item.tab && !showOrderConfirmation;
            return (
              <button
                key={item.key}
                onClick={() => handleTabChange(item.tab)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ${
                  isActive ? 'nav-item-active bg-orange-50 text-customer' : 'nav-item'
                } ${collapsed ? 'justify-center px-0' : ''}`}
              >
                <item.icon className="w-4 h-4 flex-shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1 text-left">{item.label}</span>
                    {item.badge && (
                      <span className="min-w-[20px] h-5 flex items-center justify-center bg-customer text-white text-xs font-bold rounded-full px-1.5">
                        {item.badge}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border space-y-1">
          <ThemeToggle collapsed={collapsed} showLabel />
          <LanguageToggle collapsed={collapsed} />
          <a
            href="/api/auth/logout"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium nav-item ${
              collapsed ? 'justify-center px-0' : ''
            }`}
            title={collapsed ? t('nav.signOut') : undefined}
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            {!collapsed && <span>{t('nav.signOut')}</span>}
          </a>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <CustomerTopbar
          onProfileClick={() => handleTabChange('profile')}
          onSearch={setSearchQuery}
          user={customerUser}
        />
        <main
          className={`flex-1 overflow-y-auto min-w-0 pb-20 md:pb-6 ${
            activeTab === 'discover' && selectedRestaurant && !showOrderConfirmation
              ? ''
              : 'p-4 sm:p-6 xl:p-8 space-y-6 sm:space-y-8'
          }`}
        >
          <CustomerTabContent
            activeTab={activeTab}
            selectedRestaurant={selectedRestaurant}
            onSelectRestaurant={setSelectedRestaurant}
            onBackFromMenu={() => setSelectedRestaurant(null)}
            cartItems={cartItems}
            updateQty={updateQty}
            removeItem={removeItem}
            addToCart={addToCart}
            onGoDiscover={() => {
              setActiveTab('discover');
              setShowOrderConfirmation(false);
            }}
            onGoCart={() => {
              setActiveTab('cart');
              setShowOrderConfirmation(false);
            }}
            deliveryAddress={deliveryAddress}
            onDeliveryAddressChange={setDeliveryAddress}
            savedAddresses={savedAddresses}
            onAddSavedAddress={handleAddSavedAddress}
            onRemoveSavedAddress={handleRemoveSavedAddress}
            onSelectSavedAddress={setDeliveryAddress}
            removePurchasedItems={removePurchasedItems}
            showOrderConfirmation={showOrderConfirmation}
            orderTotals={orderTotals}
            confirmationItems={confirmationItems}
            onConfirmOrder={handleConfirmOrder}
            onBackFromConfirmation={handleBackFromConfirmation}
            onOrderSuccess={handleOrderSuccess}
      onProfileUpdate={(userData) => {
              setCustomerUser(userData);
              window.dispatchEvent(
                new CustomEvent('fooddash:customer-profile-updated', { detail: userData })
              );
            }}
            activeOrderId={activeOrderId}
            onClearActiveOrder={() => {
              setMinimizedOrderId(activeOrderId);
              setActiveOrderId(null);
            }}
            onRateRestaurant={handleRateRestaurant}
            searchQuery={searchQuery}
            onOpenAiPicks={(lane) =>
              router.push(`/customer-dashboard/ai-picks?lane=${lane}`)
            }
          />
        </main>
      </div>

      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card border-t border-border flex items-center justify-around px-0.5 py-1 safe-area-pb">
        {navItems.map((item) => {
          const isActive = activeTab === item.tab && !showOrderConfirmation;
          return (
            <button
              key={`mobile-${item.key}`}
              onClick={() => handleTabChange(item.tab)}
              className={`relative flex flex-col items-center gap-0.5 px-1.5 py-2 rounded-xl transition-all duration-150 min-w-0 flex-1 ${
                isActive ? 'text-customer' : 'text-muted-foreground'
              }`}
            >
              <div className="relative">
                <item.icon
                  className={`w-5 h-5 ${isActive ? 'text-customer' : 'text-muted-foreground'}`}
                />
                {item.badge && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 flex items-center justify-center bg-customer text-white text-[10px] font-bold rounded-full px-1">
                    {item.badge}
                  </span>
                )}
              </div>
              <span
                className={`text-[10px] font-semibold leading-tight truncate w-full text-center ${
                  isActive ? 'text-customer' : 'text-muted-foreground'
                }`}
              >
                {item.label}
              </span>
              {isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 bg-customer rounded-full" />
              )}
            </button>
          );
        })}
      </nav>

      {minimizedOrderId && !activeOrderId && (
        <MinimizedOrderPill
          orderId={minimizedOrderId}
          onOpen={() => {
            setActiveOrderId(minimizedOrderId);
            setMinimizedOrderId(null);
            setActiveTab('discover');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onFinished={() => setMinimizedOrderId(null)}
        />
      )}
    </div>
  );
}

const PILL_ACTIVE = ['PENDING', 'PLACED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'];

/** Floating "order in progress" button after the tracker was closed; hides once the order is finished. */
function MinimizedOrderPill({ orderId, onOpen, onFinished }: { orderId: string; onOpen: () => void; onFinished: () => void }) {
  const [label, setLabel] = useState('');
  // Keep the latest callback without re-running the polling effect on every render.
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch(`/api/orders/${orderId}`, { cache: 'no-store' });
        const data = await res.json();
        const status = String(data?.order?.status || '').toUpperCase();
        if (cancelled) return;
        if (!PILL_ACTIVE.includes(status)) {
          finishedRef.current();
          return;
        }
        const words: Record<string, string> = {
          PENDING: 'Waiting for restaurant',
          PLACED: 'Waiting for restaurant',
          PREPARING: 'Being prepared',
          READY: 'Ready, finding a rider',
          OUT_FOR_DELIVERY: 'Rider on the way',
        };
        setLabel(`${data.order.orderNumber || 'Order'} · ${words[status]}`);
      } catch {
        /* keep the last label */
      }
    };
    void check();
    const id = setInterval(check, 15_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [orderId]);

  if (!label) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full bg-customer px-4 py-2.5 text-sm font-bold text-white shadow-lg md:bottom-6"
    >
      <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
      {label} · Track
    </button>
  );
}
