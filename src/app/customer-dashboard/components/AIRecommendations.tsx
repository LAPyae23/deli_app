'use client';

import { useT } from '@/lib/i18n';
import React, { useEffect, useMemo, useState } from 'react';
import {
  CloudRain,
  Cloud,
  CloudLightning,
  Flame,
  Sparkles,
  Info,
  UtensilsCrossed,
  Sun,
} from 'lucide-react';
import AppImage from '@/components/ui/AppImage';
import { toast } from 'sonner';
import { formatMMK } from '@/lib/currency';
import { getDishImage, AI_PICKS_FALLBACK_ITEMS } from '@/lib/dishImages';

function weatherIcon(kind?: string) {
  const w = String(kind || 'Sunny');
  if (w === 'Rainy') return CloudRain;
  if (w === 'Stormy') return CloudLightning;
  if (w === 'Cloudy') return Cloud;
  return Sun;
}

type RecItem = {
  id?: string;
  name: string;
  category: string;
  price: number;
  score?: number;
  restaurantName?: string;
  restaurantId?: string;
  image?: string;
  imageAlt?: string;
  orderCount?: number;
};

type RecSection = {
  label: string;
  reason: string;
  weather?: string;
  items: RecItem[];
};

type FeaturedPick = {
  title: string;
  reason: string;
  weather?: string;
  item: RecItem | null;
};

type RecommendationsPayload = {
  success: boolean;
  weather?: string;
  favoriteCategory?: string;
  featured?: {
    weather?: FeaturedPick;
    trending?: FeaturedPick;
    recommended?: FeaturedPick;
  };
  personalized?: RecSection;
  weatherBased?: RecSection;
  trending?: RecSection;
  message?: string;
};

function recFromFallback(tag: string): RecItem[] {
  return AI_PICKS_FALLBACK_ITEMS.filter((row) => {
    if (tag === 'rain') return row.reasonTag === 'rain' || row.category === 'Burmese';
    if (tag === 'Sunny') return row.reasonTag === 'Sunny';
    if (tag === 'spicy') return row.reasonTag === 'spicy';
    if (tag === 'hlaing') return row.reasonTag === 'hlaing' || (row.name as string) === 'Shan Noodles';
    return true;
  }).map((row) => ({
    name: row.name,
    category: row.category,
    price: row.price,
    image: row.image,
    imageAlt: row.name,
    restaurantName: 'Hlaing Township Shan Noodle',
    orderCount: tag === 'hlaing' ? 52 : undefined,
  }));
}

function demoPayload(weatherLabel = 'Rainy'): RecommendationsPayload {
  const weatherItems = weatherLabel === 'Sunny' ? recFromFallback('Sunny') : recFromFallback('rain');
  const recommended = recFromFallback('spicy');
  const trending = recFromFallback('hlaing');
  const weatherReason =
    weatherLabel === 'Sunny'
      ? 'Drinks and ice cream for a sunny day'
      : 'Mohinga and hot soup for the rain';

  return {
    success: true,
    weather: weatherLabel,
    featured: {
      weather: {
        title: 'Perfect Weather Match',
        reason: weatherReason,
        weather: weatherLabel,
        item: weatherItems[0] || null,
      },
      trending: {
        title: 'Trending near you',
        reason: 'Popular right now',
        item: trending[0] || null,
      },
      recommended: {
        title: 'Recommended for You',
        reason: 'Picked from the menu for you',
        item: recommended[0] || null,
      },
    },
    personalized: {
      label: 'Based on your past orders',
      reason: 'Picked from the menu for you',
      items: recommended,
    },
    weatherBased: {
      label: `Perfect for a ${weatherLabel} day`,
      reason: weatherReason,
      weather: weatherLabel,
      items: weatherItems,
    },
    trending: {
      label: 'Trending near you',
      reason: 'Popular right now',
      items: trending,
    },
  };
}

function FeaturedCard({
  title,
  reason,
  item,
  weather,
  accent,
  icon,
  onClick,
}: {
  title: string;
  reason: string;
  item: RecItem | null | undefined;
  weather?: string;
  accent: string;
  icon: React.ReactNode;
  onClick?: () => void;
}) {
  const WeatherIcon = weatherIcon(weather);
  if (!item) return null;
  const photo = item.image || getDishImage(item.name);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => (item.restaurantName ? openRestaurant(item) : onClick?.())}
      className="w-[240px] shrink-0 cursor-pointer snap-start overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:w-[260px] lg:w-auto lg:shrink"
    >
      <div className="relative h-32 bg-muted lg:h-40">
        {photo ? (
          <AppImage
            src={photo}
            alt={item.imageAlt || item.name}
            fill
            fallbackSrc="/assets/images/no_image.png"
            className="object-cover"
            sizes="260px"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <UtensilsCrossed className="h-8 w-8" />
          </div>
        )}
        <div
          className={`absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white shadow-sm ${accent}`}
        >
          {weather ? <WeatherIcon className="h-3 w-3" /> : icon}
          {title}
        </div>
      </div>
      <div className="space-y-1 p-3">
        <p className="line-clamp-1 text-sm font-bold text-foreground">{item.name}</p>
        {item.restaurantName && (
          <p className="truncate text-[11px] text-muted-foreground">{item.restaurantName}</p>
        )}
        <p className="text-[11px] font-medium leading-snug text-muted-foreground">{reason}</p>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-customer font-tabular">{formatMMK(item.price)}</p>
          <AddButton item={item} />
        </div>
      </div>
    </div>
  );
}

export type AiLane = 'recommended' | 'weather' | 'trending';

type LaneDef = {
  key: AiLane;
  title: string;
  short: string;
  icon: React.ReactNode;
  accent: string;
  activeClass: string;
  items: RecItem[];
  reason: string;
};

const CART_KEY = 'fooddash-customer-cart';

/** Put a recommended dish in the cart (dashboard: live event; other pages: saved cart). */
function addDishToCart(item: RecItem) {
  if (!item.restaurantId) {
    toast.error('Open the restaurant to add this dish');
    return;
  }
  const line = {
    id: item.id || `rec-${item.name}`,
    name: item.name,
    options: '',
    unitPrice: Number(item.price) || 0,
    quantity: 1,
    restaurantId: item.restaurantId,
    restaurantName: item.restaurantName || '',
    image: item.image || getDishImage(item.name) || '',
    imageAlt: item.imageAlt || item.name,
  };
  if (window.location.pathname === '/customer-dashboard') {
    window.dispatchEvent(new CustomEvent('fooddash:add-to-cart', { detail: [line] }));
  } else {
    try {
      const cart = JSON.parse(localStorage.getItem(CART_KEY) || '[]') as Array<typeof line>;
      const found = cart.find((c) => c.id === line.id);
      if (found) found.quantity += 1;
      else cart.push(line);
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      localStorage.setItem(CART_KEY, JSON.stringify([line]));
    }
  }
  toast.success(`${item.name} added to your cart`);
}

/** Open the dish's restaurant menu on the dashboard. */
function openRestaurant(item: RecItem) {
  if (!item.restaurantName) return;
  if (window.location.pathname === '/customer-dashboard') {
    window.dispatchEvent(new CustomEvent('fooddash:open-restaurant', { detail: item.restaurantName }));
  } else {
    window.location.href = `/customer-dashboard?restaurant=${encodeURIComponent(item.restaurantName)}`;
  }
}

function AddButton({ item }: { item: RecItem }) {
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        addDishToCart(item);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.stopPropagation();
          addDishToCart(item);
        }
      }}
      className="inline-flex items-center gap-1 rounded-lg bg-customer px-2.5 py-1 text-xs font-bold text-white hover:opacity-90"
      aria-label={`Add ${item.name} to cart`}
    >
      + Add
    </span>
  );
}

function ItemCard({ item }: { item: RecItem }) {
  const photo = item.image || getDishImage(item.name);
  return (
    <article
      onClick={() => openRestaurant(item)}
      className="w-[158px] shrink-0 cursor-pointer snap-start overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition hover:shadow-md sm:w-[172px] lg:w-auto lg:shrink"
    >
      <div className="relative h-24 bg-gradient-to-br from-primary/10 to-accent/10">
        {photo ? (
          <AppImage
            src={photo}
            alt={item.name}
            fill
            fallbackSrc="/assets/images/no_image.png"
            className="object-cover"
            sizes="172px"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-primary/70">
            <UtensilsCrossed className="h-7 w-7" />
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary shadow-sm">
          {item.category}
        </span>
      </div>
      <div className="space-y-1 p-3">
        <p className="line-clamp-2 text-sm font-semibold text-foreground">{item.name}</p>
        {item.restaurantName && (
          <p className="truncate text-[11px] text-muted-foreground">{item.restaurantName}</p>
        )}
        <div className="flex items-center justify-between gap-1">
          <p className="text-sm font-bold text-primary font-tabular">{formatMMK(item.price)}</p>
          <AddButton item={item} />
        </div>
      </div>
    </article>
  );
}

export default function AIRecommendations({
  initialLane = 'recommended',
  compactEntry = false,
  onOpenLane,
  weather,
  township,
}: {
  initialLane?: AiLane;
  compactEntry?: boolean;
  onOpenLane?: (lane: AiLane) => void;
  weather?: string;
  /** Township of the delivery address in use — "Trending" is computed for it. */
  township?: string;
}) {
  const [data, setData] = useState<RecommendationsPayload>(() =>
    demoPayload(weather || 'Rainy')
  );
  const [active, setActive] = useState<AiLane>(initialLane);
  const { t } = useT();

  useEffect(() => {
    setActive(initialLane);
  }, [initialLane]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const customerId = localStorage.getItem('fooddash_session_id') || '';
        const params = new URLSearchParams();
        if (customerId) params.set('customerId', customerId);
        if (weather) params.set('weather', weather);
        if (township) params.set('township', township);
        const res = await fetch(`/api/customer/recommendations?${params.toString()}`);
        const json = (await res.json()) as RecommendationsPayload;
        if (!res.ok || !json.success) return;
        if (!cancelled) setData(json);
      } catch {
        if (!cancelled) setData(demoPayload(weather || 'Rainy'));
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [weather, township]);

  const weatherData = data.weatherBased?.weather || data.weather || 'Sunny';

  const lanes: LaneDef[] = useMemo(() => {
    return [
      {
        key: 'recommended',
        title: 'Recommended for You',
        short: 'Recommend',
        icon: <Sparkles className="h-4 w-4" />,
        accent: 'bg-primary text-white',
        activeClass: 'bg-primary text-white shadow-md shadow-primary/25',
        items: data.personalized?.items || [],
        reason: data.personalized?.reason || 'Picked from the menu for you',
      },
      {
        key: 'weather',
        title: 'Perfect Weather Match',
        short: 'Perfect Weather',
        icon: <CloudRain className="h-4 w-4" />,
        accent: 'bg-accent text-white',
        activeClass: 'bg-accent text-white shadow-md shadow-accent/25',
        items: data.weatherBased?.items || [],
        reason:
          data.weatherBased?.reason ||
          (weatherData === 'Sunny'
            ? 'Drinks and ice cream for a sunny day'
            : 'Mohinga and hot soup for the rain'),
      },
      {
        key: 'trending',
        title: data.trending?.label || 'Trending near you',
        short: 'Trending',
        icon: <Flame className="h-4 w-4" />,
        accent: 'bg-orange-500 text-white',
        activeClass: 'bg-orange-500 text-white shadow-md shadow-orange-500/25',
        items: data.trending?.items || [],
        reason: data.trending?.reason || 'Popular right now',
      },
    ];
  }, [data, weatherData]);

  const activeLane = lanes.find((l) => l.key === active) || lanes[0];

  if (compactEntry) {
    const featured = data.featured;
    const weatherPick = featured?.weather?.item || data.weatherBased?.items?.[0];
    const trendingPick = featured?.trending?.item || data.trending?.items?.[0];
    // Avoid showing the same dish twice across the three featured cards.
    const usedNames = new Set(
      [weatherPick?.name, trendingPick?.name].filter(Boolean).map((n) => String(n).toLowerCase())
    );
    const recommendedCandidates = [featured?.recommended?.item, ...(data.personalized?.items || [])].filter(
      Boolean
    ) as RecItem[];
    const recommendedPick =
      recommendedCandidates.find((i) => !usedNames.has(i.name.toLowerCase())) || recommendedCandidates[0];
    const weatherLabel = featured?.weather?.weather || weatherData;

    return (
      <div className="mb-5 animate-fade-in">
        <div className="mb-3 flex items-end justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-base font-bold text-foreground">
              <Sparkles className="h-4 w-4 text-customer" />
              {t('ai.title')}
            </h2>
            <p className="text-xs text-muted-foreground">{t('ai.sub')}</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenLane?.('recommended')}
            className="shrink-0 text-xs font-semibold text-customer hover:underline"
          >
            {t('ai.seeAll')}
          </button>
        </div>
        <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 scrollbar-hide snap-x snap-mandatory lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0">
          <FeaturedCard
            title={t('ai.weather')}
            reason={
              featured?.weather?.reason ||
              (weatherLabel === 'Sunny'
                ? 'Drinks and ice cream for a sunny day'
                : 'Mohinga and hot soup for the rain')
            }
            item={weatherPick}
            weather={weatherLabel}
            accent="bg-sky-500"
            icon={<CloudRain className="h-3 w-3" />}
            onClick={() => onOpenLane?.('weather')}
          />
          <FeaturedCard
            title={featured?.trending?.title || 'Trending near you'}
            reason={featured?.trending?.reason || 'Popular right now'}
            item={trendingPick}
            accent="bg-orange-500"
            icon={<Flame className="h-3 w-3" />}
            onClick={() => onOpenLane?.('trending')}
          />
          <FeaturedCard
            title={t('ai.recommended')}
            reason={
              featured?.recommended?.reason || 'Picked from the menu for you'
            }
            item={recommendedPick}
            accent="bg-customer"
            icon={<Sparkles className="h-3 w-3" />}
            onClick={() => onOpenLane?.('recommended')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-primary" />
        <div>
          <h2 className="text-lg font-bold text-foreground">AI Picks for You</h2>
          <p className="text-xs text-muted-foreground">History · weather · market trends</p>
        </div>
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 scrollbar-hide">
        {lanes.map((lane) => {
          const selected = lane.key === active;
          return (
            <button
              key={lane.key}
              type="button"
              onClick={() => setActive(lane.key)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition ${
                selected
                  ? lane.activeClass
                  : 'border border-border bg-card text-foreground hover:bg-muted'
              }`}
            >
              {lane.icon}
              {lane.short}
            </button>
          );
        })}
      </div>

      {activeLane && (
        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-foreground">{activeLane.title}</h3>
              <div className="mt-1.5 inline-flex max-w-full items-start gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1">
                <Info className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                <p className="text-[11px] font-medium leading-snug text-muted-foreground">
                  {activeLane.reason}
                </p>
              </div>
            </div>
          </div>

          {activeLane.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
              No picks in this lane yet.
            </div>
          ) : (
            <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 scrollbar-hide snap-x snap-mandatory lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0 xl:grid-cols-6">
              {activeLane.items.map((item, index) => (
                <ItemCard key={`${activeLane.key}-${item.name}-${index}`} item={item} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
