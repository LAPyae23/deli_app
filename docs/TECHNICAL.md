# FoodDash: Technical Explanation

This document explains how FoodDash works inside: architecture, security, data, money and the main flows. It is written for developers who will run, change or review the code. For the product/business view, see [PROJECT_OVERVIEW.md](../PROJECT_OVERVIEW.md).

- Live: https://deli-app-eta.vercel.app
- Repo: `LAPyae23/deli_app` (branch `main` deploys to production)

---

## 1. Architecture at a glance

```
 Browser (4 portals)                        Vercel (Node.js, Fluid Compute)                 Data / services
┌──────────────────────┐   cookie JWT   ┌────────────────────────────────────┐        ┌───────────────────────┐
│ /customer-dashboard  │ ─────────────▶ │ middleware.ts                      │        │ MongoDB (Mongoose)    │
│ /restaurant-vendor-… │                │  • verifies fooddash_session JWT   │        │  orders, users, menus │
│ /rider-fleet-…       │                │  • role rules per /api prefix      │ ─────▶ │  rate limits, cache   │
│ /super-admin-…       │ ◀───────────── │  • sets x-auth-user-id / -role     │        └───────────────────────┘
└──────────────────────┘   JSON / SSE   │ app/api/**/route.ts (REST handlers)│        Open-Meteo (weather)
                                         │ lib/* (pricing, promos, ETA, ML…)  │ ─────▶ OSRM / Nominatim (maps)
                                         └────────────────────────────────────┘        Web Push, OpenAI (optional)
```

- **One Next.js 15 app** (App Router, React 19, TypeScript) serves all four portals and the API.
- **MongoDB** is the only required data store. Rate limits, counters and the shared cache also live there unless Redis is configured.
- **No separate backend.** Every API is a route handler under `src/app/api/`.

### Folder map

| Path | What lives there |
|---|---|
| `src/middleware.ts` | Authentication and role checks for every `/api/*` and portal page |
| `src/app/api/` | ~80 REST route handlers (orders, parcels, menu, admin, rider, customer, …) |
| `src/app/customer-dashboard/` | Customer app: discover, cart, checkout, live tracking, parcels, group orders |
| `src/app/restaurant-vendor-portal/` | Order queue, menu and stock, store status, analytics |
| `src/app/rider-fleet-dashboard/` | Dispatch, routes, parcels, wallet/remittance, demand heatmap |
| `src/app/super-admin-management-terminal/` | Approvals, users, promos, config, analytics, support inbox |
| `src/models/` | 16 Mongoose models |
| `src/lib/` | Business logic shared by routes (pricing, promotions, ETA model, recommender, push, …) |
| `src/components/` | Shared UI (ChatWidget, SessionGuard, ApprovalBanner, theme, language) |
| `scripts/` | Seed scripts and an API smoke test |
| `tests/` | Vitest unit and integration tests (in-memory MongoDB) |

---

## 2. Authentication and authorization

### Sessions
- Login (`POST /api/auth/login`) checks the bcrypt password and the **role the user picked**. On success it sets an **HS256 JWT** in the cookie `fooddash_session` (`lib/auth.ts`):
  - payload: `sub` = user id, `role`; lifetime 7 days
  - cookie: `httpOnly`, `sameSite=lax`, `secure` in production
  - signed with `AUTH_SECRET` (must be 32+ characters in production, or the app refuses to start auth)
- `GET /api/auth/me` returns `{ signedIn, userId, role }`. Logout clears the cookie.

### Middleware (`src/middleware.ts`)
Every `/api/*` request and portal page goes through the middleware:
1. Verifies the JWT. It **deletes any `x-auth-user-id` / `x-auth-role` headers sent by the client**, then sets them from the verified token. Route handlers read the session only through `getSession(request)`.
2. Applies the first matching rule in `API_RULES`. Rules can be `public`, open to any signed-in user, or limited to certain roles (for example `/api/admin/` → ADMIN).
3. **Own-ID guard:** a non-admin may only pass their own id in `customerId` / `restaurantId` / `riderId` query parameters. Otherwise the request gets 403.
4. Portal pages redirect to `/sign-up-login-screen` when the role doesn't match. A `?next=` parameter returns the user to the page afterwards (used by group-order invite links).

### Object-level access
Middleware only knows roles. Each route also checks that the caller is a party to the record:
- `lib/orderAccess.ts → canAccessOrder()`: customer = owner, restaurant = seller, rider = assigned rider or an unassigned order in the dispatch pool, admin = all. **`riderId` is the source of truth for "unassigned".**
- `lib/parcels.ts → isParty()`: the same idea for parcels (sender, recipient, extra-stop recipients, rider).
- `GET /api/orders/:id/contacts` returns phone numbers **only to the customer, restaurant and assigned rider of a live order**. After delivery or cancellation it returns 409.

### Approval flow
New RESTAURANT and RIDER sign-ups get a `PENDING` profile. A restaurant cannot open its store, a rider cannot go Online, and nobody can order from an unapproved shop until an admin approves it (`/api/admin/approvals`). The `ApprovalBanner` component shows the status. Admin accounts cannot be self-registered.

### Multiple tabs
The browser has one session cookie, so signing in as another role in a second tab changes the session for every tab. `SessionGuard` polls `/api/auth/me` (on focus, on storage events and every 20 s). If the role or user changed, it covers the page with "You switched accounts in another tab" instead of letting API calls fail with 403s.

### Rate limits (`lib/rateLimit.ts`, stored in MongoDB with a TTL index)
| Key | Limit | Why |
|---|---|---|
| Wrong password per email | 5 / 15 min | Brute-force protection |
| Wrong logins per IP | 60 / 15 min | **Only failures count.** Many Myanmar phones share one carrier IP |
| Sign-ups per IP | 30 / hour | Spam protection without blocking friends on one wifi |
| Chat messages per user | 20 / min | Spam |
| AI assistant per user/IP | 30 / hour | Cost control |
| Uploads per user | 30 / hour | Storage abuse |
| Wrong parcel PIN per parcel | 5, then 15 min lock | A 4-digit PIN must not be guessable |

---

## 3. Data model (`src/models/`)

| Model | Purpose / key fields |
|---|---|
| `User` | email (unique), bcrypt password, role, name, phone |
| `CustomerProfile` | `customerId`, saved addresses (with lat/lng), loyalty points, streak |
| `RestaurantProfile` | `restaurantId`, name, township, lat/lng, opening/closing time, `storeStatus` (OPEN/BUSY/CLOSED), `approvalStatus` |
| `RiderProfile` | `riderId`, status Online/Offline, vehicle, phone, wallet balance (COD float), `approvalStatus`, `isBlocked` |
| `MenuItem` | `restaurantId`, name, price, `discountPrice`, category, add-ons, stock, `isAvailable` |
| `Order` | customer/restaurant/rider ids, items, `status`, `totals`, `deliveryAddress`, `distanceKm`, `tipAmount`, `orderNumber`, weather, ratings |
| `Parcel` | sender, recipient(s), pickup/drop-off, `deliveryPin`, rider, status |
| `GroupOrder` | 6-character `code`, host, restaurant, members[] with items, status OPEN/LOCKED/PLACED/CANCELLED, expiry |
| `Message` | sender, receiver, roles, text (max 1000), `orderId` |
| `PromoCode` / `PromoRedemption` | campaign codes and who used them (unique indexes stop double use) |
| `Approval` | admin inbox items for sign-ups |
| `SystemConfig` | commission rates, surge threshold, zones |
| `RiderRoute` | planned stop sequences for riders |
| `StoredImage` | uploaded images (served from `/api/images/:id`) |
| `ErrorLog` | server and browser errors (`lib/monitoring.ts`, `/api/client-errors`) |

**Indexes.** Mongoose runs with `bufferCommands` off, so its automatic index build can fail silently on a fresh database. `lib/mongodb.ts → ensureIndexes()` calls `createIndexes()` for every model after connecting. Without this, unique rules (duplicate emails, a promo used twice) would not be enforced.

**On-connect maintenance** (`lib/mongodb.ts`):
- builds the indexes
- repairs old orders that are flagged `unassigned: true` but already have a `riderId`
- `lib/demoSetup.ts` keeps the demo restaurant open 24 h and approved, and the demo rider approved. It is skipped when `NEXT_PUBLIC_HIDE_DEMO_LOGINS=1`.

---

## 4. Money: how an order is priced

All prices are calculated **on the server**. Totals, fees and discounts sent by the client are ignored (`lib/orderPricing.ts`, `POST /api/orders`).

```
road km        = straight-line km (haversine) × 1.3           (lib/geo.ts, rounded to 2 decimals)
delivery fee   = 1,000 Ks + 300 Ks × road km
tax            = 8% × subtotal
tip            = customer's choice, capped at 100,000 Ks, never negative
total          = subtotal + tax + delivery fee + tip − promo discount − points discount

rider earning      = delivery fee − rider commission (default 10%) + tip
platform revenue   = restaurant commission (default 30% of subtotal) + rider commission
COD owed by rider  = total − rider earning
```

- The cart (`CartPanel.tsx`) uses the same formula and rounding, so the customer sees the same fee the server charges.
- **Promo codes** (`lib/promotions.ts`): PERSONAL (granted by an admin from RFM segments), STREAK (7-day login voucher) and CAMPAIGN (`PromoCode` collection). Codes are trimmed and upper-cased. Each use is recorded in `PromoRedemption` with a unique index, so two orders placed at the same moment cannot both use a one-time code.
- **Loyalty points** (`lib/loyalty.ts`): earn 1 point per 1,000 Ks of food on delivered orders. Each point is worth 20 Ks. The minimum spend is 50 points, and points can cover at most 30% of the subtotal. Points are deducted atomically and refunded if the order is cancelled.
- **Surge is not charged or paid yet** (`surgePrice = 0`). The rider heatmap shows busy zones only. It does not promise extra pay.
- **Rider COD wallet** (`lib/riderWallet.ts`): on cash orders the rider holds the money and the "owed amount" is deducted from their wallet. At −50,000 Ks the rider is automatically blocked from new dispatches until they remit (`/api/rider/remittance`).
- **Parcels** (`lib/parcelPricing.ts`): the rider keeps 85% of the fare and the platform keeps 15%.

---

## 5. Order lifecycle

```
PENDING ──restaurant accepts──▶ PREPARING ──▶ READY ──rider claims──▶ OUT_FOR_DELIVERY ──▶ DELIVERED
   │                               │            │
   ├─ restaurant rejects ─▶ REJECTED            │
   ├─ customer cancels (PENDING / PREPARING / READY) ─▶ CANCELLED
   └─ no answer for 20 min ─▶ CANCELLED (lib/staleOrders.ts)
```

**Placing an order (`POST /api/orders`):**
1. The customer id always comes from the session, never from the request body.
2. Item prices, add-ons, stock and the restaurant come from the database.
3. The restaurant must be **approved**. ASAP orders need an open store. Scheduled orders must be at least 30 minutes ahead, at most 3 days ahead, and inside opening hours (`lib/schedule.ts`).
4. Pricing (section 4). The promo code and points are claimed atomically, and both are released if a later step fails.
5. The current Yangon weather is attached (Open-Meteo, cached 15 min).
6. The ETA comes from a learned regression model (`lib/etaModel.ts`) when there is enough history, otherwise from a rule (3 min per road km plus handling time).
7. The order number comes from an **atomic counter** (`lib/counters.ts`), so parallel orders never share a number.
8. Menu stock is decremented. If stock ran out in the meantime, the item is marked unavailable.
9. The restaurant gets a push notification.

**Status changes (`PATCH /api/orders/:id`):**
- `STATUS_TRANSITIONS` lists which role may move which status to which. `ALLOWED_FIELDS` lists which body fields each role may change. Everything else is ignored.
- Writes are **atomic compare-and-set**. The update only lands if the status (and, for a rider claim, the empty `riderId`) is still what was checked. Two riders tapping Accept at once: exactly one wins, the other gets "Another rider has already taken this order".
- Asking for the status the order already has returns success (for example "Mark as Picked Up" right after accepting).
- Delivered orders award loyalty points and settle the rider wallet. Cancelled orders refund points.

**Dispatch (fairness).** A new order is offered first to the **3 online riders nearest the restaurant**. After **45 seconds** every online, unblocked rider can see it. Only orders with no `riderId` appear in the pool. Riders who decline or let the 30-second timer run out don't see that order again.

**Live tracking.** `GET /api/orders/:id/stream` is a **Server-Sent Events** stream. It re-reads the order and pushes status, rider position and ETA changes. Each connection is short (to fit serverless limits), and the browser's `EventSource` reconnects automatically. The map uses Leaflet with OpenStreetMap tiles, and routes come from OSRM.

---

## 6. Other features

| Feature | How it works | Key files |
|---|---|---|
| **Parcels** | Send items across Yangon, with extra stops. The recipient gets a 4-digit PIN, and the rider needs it to mark the parcel delivered (5 tries, then a 15-minute lock). A rider can hold at most 2 active parcels. Same 3-nearest / 45 s dispatch rule as food. The rider pool never shows PINs or phone numbers. | `api/parcels/*`, `lib/parcels.ts` |
| **Group orders** | The host creates a 6-character code for one restaurant (up to 12 members, expires after 3 h). Members join and add dishes (quantity capped at 20). Only the host can lock, cancel or place the order. Placing goes through the normal order route, and the bill split is computed per member. | `api/group-orders/*`, `lib/groupOrders.ts` |
| **Chat** | Order-scoped messages between customer, restaurant and rider, plus a support inbox (fixed admin id). Messages are polled. Unread badges count messages from the other person since the chat was last opened (stored per order in localStorage). | `api/messages`, `ChatWidget.tsx`, `hooks/useUnreadMessages.ts` |
| **Calling** | Call buttons fetch `/api/orders/:id/contacts` and open `tel:`. Numbers are not stored on the order. | `api/orders/[id]/contacts` |
| **AI assistant** | Uses `gpt-4o-mini` through Vercel AI Gateway (`AI_GATEWAY_API_KEY` or OIDC) or OpenAI (`OPENAI_API_KEY`), with the real menu as context. If no key is set or the call fails, an **offline assistant** answers from the live menu, so the chat never shows an error. Customers must be signed in. | `api/chat`, `lib/localAssistant.ts` |
| **Voice / text ordering** | Splits "2 mohinga and a cola" (English or Burmese) into parts and fuzzy-matches each against menu names and Burmese aliases. | `lib/voiceOrder.ts`, `api/voice-order` |
| **Search** | `GET /api/search?q=` finds restaurants by dish name or category. User input is regex-escaped. | `api/search` |
| **Recommendations** | Hybrid recommender with five scores: item-to-item collaborative filtering (cosine), category affinity, weather lift, township trend and popularity. Used for AI Picks and For You. | `lib/recommender.ts`, `lib/weatherDemand.ts` |
| **Restaurant insights** | Weather-based prep suggestions (only after 3+ days of matching weather history), kitchen bottleneck day, busiest hours, top dishes. | `api/restaurant/insights`, `api/restaurant/analytics` |
| **Rider heatmap** | Live orders vs. available riders per township. A zone is "busy" when orders exceed riders by the admin threshold (default 2×). | `api/rider/heatmap` |
| **Admin analytics** | RFM segmentation, Apriori market-basket rules, linear regression for prep and travel time, executive summary PDF, CSV export. | `api/admin/*`, `lib/mlAnalytics.ts` |
| **Push notifications** | Web Push (Android Chrome, desktop, iOS 16.4+ home-screen). VAPID keys come from env vars or are generated once and stored in MongoDB. | `lib/push.ts`, `lib/notify.ts` |
| **Languages / theme** | English and Myanmar text (`lib/i18n.ts`, saved in localStorage), light and dark mode. | `LanguageToggle`, `ThemeToggle` |

---

## 7. Caching and background work

- **Shared cache** (`lib/sharedCache.ts`): L1 is in-memory per server instance. L2 is Upstash Redis when `UPSTASH_REDIS_REST_URL`/`_TOKEN` (or Vercel KV's `KV_REST_API_*`) are set, otherwise a MongoDB collection. Heavy analytics (weather demand, recommender data) are cached.
- **Heavy reports** use MongoDB aggregation pipelines, so the server summarizes 10,000+ orders without loading them into memory.
- **Cron** (`vercel.json`): `/api/cron/weather-sync` runs daily at 18:30 UTC (01:00 Yangon). It adds real historical weather to orders. Protected by `CRON_SECRET` when that is set.
- **Stale orders** are cancelled lazily whenever orders are read. No separate worker is needed.

---

## 8. Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | **Yes** | MongoDB connection string |
| `AUTH_SECRET` | **Yes (prod)** | 32+ character secret that signs session JWTs |
| `NEXT_PUBLIC_HIDE_DEMO_LOGINS` | Pilot | `1` hides the demo accounts on the login page and turns off demo setup |
| `AI_GATEWAY_API_KEY` or `OPENAI_API_KEY` | No | Enables the AI assistant (otherwise the offline assistant answers) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | No | Web Push keys (auto-generated if missing) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_*`) | No | Redis level of the shared cache |
| `CRON_SECRET` | Recommended | Protects the cron route |
| `NEXT_PUBLIC_OSRM_URL`, `NEXT_PUBLIC_NOMINATIM_URL` | Recommended for production | Self-hosted routing and geocoding (`docker-compose.maps.yml`). The free public servers are rate-limited. |

Never commit real values. Set them in Vercel → Project → Settings → Environment Variables.

---

## 9. Run, test, deploy

```bash
npm install
# .env: MONGODB_URI=...  AUTH_SECRET=<32+ random chars>
npm run seed          # demo users, restaurants, menus, orders
npm run dev           # http://localhost:4028
```

- **Type-check:** `npx tsc --noEmit`
- **Lint:** `npm run lint`
- **Tests:** `npm test`. Vitest runs against **mongodb-memory-server**, so no real database is touched.
  - `tests/unit`: pricing and geo, recommender and auth, features
  - `tests/integration`: order flow, parcel security, features
- **CI** (`.github/workflows`): on every push and pull request it runs type-check, lint and tests on Node 22.
- **Deploy:** pushing to `main` triggers a Vercel production deployment. `GET /api/health` returns the live commit SHA, so you can confirm which version is running.

---

## 10. Security checklist and known limits

**In place**
- JWT in an httpOnly cookie, and client auth headers are stripped
- Role rules in middleware plus object-level party checks in every route
- Server-side pricing, a capped tip, client totals ignored
- Atomic claims (riders, promo codes, points, order numbers, stock)
- Rate limits on login, sign-up, chat, AI, upload and parcel PINs
- Regex-escaped search, sanitized upload types, message length limit
- An automated attack script (73 checks) passes, covering cross-user access, forged ids, promo races, brute force and parcel PIN guessing

**Known limits / to do before a real launch**
- **The seed admin password is in the public repo.** Change the live admin password and do not keep demo logins in a real pilot (`NEXT_PUBLIC_HIDE_DEMO_LOGINS=1`).
- Bank / online payment is not implemented ("coming soon"). Only cash on delivery is real.
- Surge pricing is calculated for analytics but is not charged to customers or paid to riders.
- Chat and the dispatch list poll every few seconds. Live tracking uses SSE. At large scale, move to a push channel (WebSocket or a pub/sub service).
- The public OSRM and Nominatim servers are rate-limited. Self-host them for production.
- Forgot-password currently tells the user to contact support. There is no email reset flow yet.
