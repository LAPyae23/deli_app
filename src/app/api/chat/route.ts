import { openai } from '@ai-sdk/openai';
import { getSession } from '@/lib/auth';
import { clientIp, rateLimit } from '@/lib/rateLimit';
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  type LanguageModel,
  type ModelMessage,
  type UIMessage,
} from 'ai';
import { localAssistantReply, type CatalogDish } from '@/lib/localAssistant';
import dbConnect from '@/lib/mongodb';
import RestaurantProfile from '@/models/RestaurantProfile';
import MenuItem from '@/models/MenuItem';
import { gatewayAvailable } from '@/lib/aiGateway';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_RESTAURANTS = 50;
const MAX_ITEMS_PER_RESTAURANT = 8;
const MAX_CATALOG_CHARS = 14_000;

type LeanRestaurant = {
  restaurantId?: string;
  restaurantName?: string;
  township?: string;
  storeStatus?: string;
  description?: string;
};

type LeanMenuItem = {
  restaurantId?: string;
  name?: string;
  price?: number;
  description?: string;
  category?: string;
};

function isUiMessage(value: unknown): value is UIMessage {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return row.role != null && Array.isArray(row.parts);
}

async function toModelMessages(raw: unknown): Promise<ModelMessage[]> {
  if (!Array.isArray(raw) || raw.length === 0) return [];

  if (raw.some(isUiMessage)) {
    return convertToModelMessages(raw as UIMessage[]);
  }

  const converted: ModelMessage[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const role = String(row.role || '');
    if (role !== 'user' && role !== 'assistant' && role !== 'system') continue;
    const content =
      typeof row.content === 'string'
        ? row.content
        : row.content != null
          ? JSON.stringify(row.content)
          : '';
    if (!content.trim()) continue;
    converted.push({ role, content } as ModelMessage);
  }
  return converted;
}

/** AI model to use, or null when no provider is configured (then the local assistant answers). */
function pickModel(req: Request): LanguageModel | null {
  if (gatewayAvailable(req)) return 'openai/gpt-4o-mini';
  if (process.env.OPENAI_API_KEY) return openai('gpt-4o-mini');
  return null;
}

/** Text of the newest user message (UI parts or plain content). */
function lastUserText(raw: unknown): string {
  if (!Array.isArray(raw)) return '';
  for (let i = raw.length - 1; i >= 0; i--) {
    const row = raw[i] as { role?: string; content?: unknown; parts?: Array<{ type?: string; text?: string }> };
    if (row?.role !== 'user') continue;
    if (Array.isArray(row.parts)) {
      return row.parts.filter((p) => p?.type === 'text').map((p) => p.text || '').join(' ');
    }
    return typeof row.content === 'string' ? row.content : '';
  }
  return '';
}

/** Sends one finished text as a UI message stream (what useChat expects). */
function textResponse(text: string) {
  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      const id = `t-${Date.now()}`;
      writer.write({ type: 'text-start', id });
      writer.write({ type: 'text-delta', id, delta: text });
      writer.write({ type: 'text-end', id });
    },
  });
  return createUIMessageStreamResponse({ stream });
}

let lastDishes: CatalogDish[] = [];

async function loadMenuCatalog(): Promise<string> {
  const restaurants = (await RestaurantProfile.find({
    approvalStatus: { $ne: 'REJECTED' },
  })
    .select('restaurantId restaurantName township storeStatus description')
    .limit(MAX_RESTAURANTS)
    .lean()) as LeanRestaurant[];

  if (restaurants.length === 0) {
    return '(No restaurants are currently listed in FoodDash.)';
  }

  const restaurantIds = restaurants
    .map((r) => String(r.restaurantId || ''))
    .filter(Boolean);

  const menuItems = (await MenuItem.find({
    restaurantId: { $in: restaurantIds },
    isAvailable: { $ne: false },
  })
    .select('restaurantId name price description category')
    .lean()) as LeanMenuItem[];

  const itemsByRestaurant = new Map<string, LeanMenuItem[]>();
  for (const item of menuItems) {
    const id = String(item.restaurantId || '');
    if (!id) continue;
    const list = itemsByRestaurant.get(id) || [];
    if (list.length < MAX_ITEMS_PER_RESTAURANT) list.push(item);
    itemsByRestaurant.set(id, list);
  }

  const lines: string[] = [];
  const catalogDishes: CatalogDish[] = [];
  for (const restaurant of restaurants) {
    const name = String(restaurant.restaurantName || 'Restaurant').trim();
    const township = String(restaurant.township || '').trim();
    const status = String(restaurant.storeStatus || 'OPEN');
    const header = township
      ? `${name} (${township}, ${status})`
      : `${name} (${status})`;
    const items = itemsByRestaurant.get(String(restaurant.restaurantId || '')) || [];
    for (const item of items) {
      catalogDishes.push({
        restaurant: name,
        township,
        open: status.toUpperCase() === 'OPEN',
        dish: String(item.name || 'Item'),
        price: Number(item.price) || 0,
        description: String(item.description || ''),
        category: String(item.category || ''),
      });
    }
    if (items.length === 0) {
      lines.push(`- ${header}: no available menu items listed.`);
      continue;
    }
    const dishes = items
      .map((item) => {
        const dish = String(item.name || 'Item');
        const price = Number(item.price);
        const priceLabel = Number.isFinite(price) ? `${Math.round(price)} Ks` : 'price n/a';
        const desc = String(item.description || '').replace(/\s+/g, ' ').trim();
        return desc ? `${dish} (${priceLabel}) — ${desc}` : `${dish} (${priceLabel})`;
      })
      .join('; ');
    lines.push(`- ${header}: ${dishes}`);
  }

  lastDishes = catalogDishes;
  let catalog = lines.join('\n');
  if (catalog.length > MAX_CATALOG_CHARS) {
    catalog = `${catalog.slice(0, MAX_CATALOG_CHARS)}\n- (catalog truncated)`;
  }
  return catalog;
}

function buildSystemPrompt(catalog: string) {
  return `You are FoodDash Assistant, a helpful food-delivery concierge for the FoodDash app in Yangon, Myanmar.

You MUST only recommend restaurants and menu items that appear in the LIVE MENU CONTEXT below. Do not invent, guess, or mention restaurants, dishes, or prices that are not in this context. If the user asks for something that is not listed, say you cannot find it on FoodDash and suggest the closest matching items from the context.

When you recommend food:
- Name the restaurant exactly as listed
- Name the dish exactly as listed
- Include the listed price in Ks
- Mention township when it is available
- Keep answers concise and friendly

LIVE MENU CONTEXT (from the FoodDash MongoDB catalog):
${catalog}`;
}

export async function POST(req: Request) {
  try {
    // Each AI reply costs money: 30 messages per user per hour.
    const session = getSession(req);
    const limit = await rateLimit(`chat:${session?.userId || clientIp(req)}`, 30, 60 * 60_000);
    if (!limit.allowed) {
      return Response.json(
        { success: false, message: 'You have sent a lot of messages. Please try again a bit later.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
      );
    }
    const body = await req.json().catch(() => ({}));
    const incoming =
      Array.isArray(body?.messages) && body.messages.length > 0
        ? body.messages
        : body?.message
          ? [{ role: 'user', content: String(body.message) }]
          : [];

    const messages = await toModelMessages(incoming);
    if (messages.length === 0) {
      return Response.json(
        { success: false, message: 'messages is required' },
        { status: 400 }
      );
    }

    let catalog = '(Menu catalog unavailable.)';
    try {
      await dbConnect();
      catalog = await loadMenuCatalog();
    } catch (catalogError) {
      console.error('FoodDash chat catalog error:', catalogError);
    }

    // Try the AI model (if one is configured); otherwise, or if it fails, answer from the menu.
    const model = pickModel(req);
    let reply = '';
    if (model) {
      try {
        const result = await generateText({
          model,
          system: buildSystemPrompt(catalog),
          messages,
          abortSignal: AbortSignal.timeout(25_000),
        });
        reply = result.text.trim();
      } catch (aiError) {
        console.error('FoodDash chat AI error, using local assistant:', aiError);
      }
    }
    if (!reply) reply = localAssistantReply(lastUserText(incoming), lastDishes);
    return textResponse(reply);
  } catch (error) {
    console.error('FoodDash chat POST error:', error);
    return Response.json(
      { success: false, message: 'Failed to generate chat response' },
      { status: 500 }
    );
  }
}
