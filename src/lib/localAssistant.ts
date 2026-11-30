/**
 * Offline FoodDash assistant: answers from the live menu without any AI
 * provider. Used when no AI key is configured or the AI call fails, so the
 * chat never shows an error.
 */

export type CatalogDish = {
  restaurant: string;
  township: string;
  open: boolean;
  dish: string;
  price: number;
  description: string;
  category: string;
};

const isBurmese = (s: string) => /[က-႟]/.test(s);

/** Burmese and English hint words → words that appear in menu names, descriptions or categories. */
const HINTS: Array<{ match: RegExp; words: string[] }> = [
  { match: /မုန့်ဟင်းခါး|mohinga/i, words: ['mohinga'] },
  { match: /ခေါက်ဆွဲ|noodle/i, words: ['noodle', 'kauk swe'] },
  { match: /ထမင်း|rice/i, words: ['rice', 'biryani'] },
  { match: /ကြက်|chicken/i, words: ['chicken'] },
  { match: /ဝက်|pork/i, words: ['pork'] },
  { match: /အမဲ|beef/i, words: ['beef'] },
  { match: /ပုစွန်|prawn|shrimp/i, words: ['prawn', 'shrimp'] },
  { match: /လက်ဖက်|tea leaf|lahpet/i, words: ['lahpet', 'tea leaf'] },
  { match: /ကော်ဖီ|coffee/i, words: ['coffee'] },
  { match: /လက်ဖက်ရည်|milk tea|\btea\b/i, words: ['tea'] },
  { match: /သောက်|drink|juice|ဖျော်ရည်/i, words: ['drink', 'juice', 'tea', 'coffee', 'cola', 'drinks'] },
  { match: /အချို|dessert|sweet|ice cream|ရေခဲ/i, words: ['dessert', 'ice cream', 'faluda', 'cake'] },
  { match: /စပ်|spicy|hot/i, words: ['spicy', 'chilli', 'curry'] },
  { match: /မိုး|rain|cold|ချမ်း|soup|ဟင်းချို/i, words: ['soup', 'noodle', 'mohinga', 'hot'] },
  { match: /ဘာဂါ|burger/i, words: ['burger'] },
  { match: /ပီဇာ|pizza/i, words: ['pizza'] },
  { match: /သက်သတ်လွတ်|vegetarian|vegan/i, words: ['vegetarian', 'vegan', 'tofu', 'salad'] },
];
const CHEAP = /စျေးပေါ|ဈေးပေါ|cheap|budget|affordable/i;
const GREETING = /^(hi|hello|hey|mingalar|မင်္ဂလာ)/i;

function score(dish: CatalogDish, text: string, extra: string[]) {
  const hay = `${dish.dish} ${dish.description} ${dish.category} ${dish.restaurant} ${dish.township}`.toLowerCase();
  let s = 0;
  for (const w of extra) if (hay.includes(w)) s += 3;
  for (const token of text.toLowerCase().split(/[^a-z0-9က-႟]+/).filter((t) => t.length > 2)) {
    if (hay.includes(token)) s += 2;
  }
  if (dish.open) s += 1;
  return s;
}

export function localAssistantReply(question: string, dishes: CatalogDish[]): string {
  const my = isBurmese(question);
  const text = question.trim();
  if (!dishes.length) {
    return my
      ? 'အခု မီနူး data မရနိုင်သေးပါဘူး။ ခဏနေမှ ပြန်မေးပေးပါ။'
      : "I can't read the menu right now. Please try again in a moment.";
  }

  const extra = HINTS.filter((h) => h.match.test(text)).flatMap((h) => h.words);
  const openDishes = dishes.filter((d) => d.open);
  const pool = openDishes.length ? openDishes : dishes;
  let ranked = pool
    .map((d) => ({ d, s: score(d, text, extra) }))
    .filter((x) => x.s > 1)
    .sort((a, b) => b.s - a.s || a.d.price - b.d.price)
    .map((x) => x.d);

  const wantsCheap = CHEAP.test(text);
  if (wantsCheap) ranked = (ranked.length ? ranked : pool).slice().sort((a, b) => a.price - b.price);
  const picks = (ranked.length ? ranked : pool.slice().sort(() => 0.5 - Math.random())).slice(0, 3);

  const lines = picks.map(
    (d) => `• ${d.dish} — ${d.restaurant}${d.township ? ` (${d.township})` : ''} · ${Math.round(d.price).toLocaleString()} Ks`
  );
  const matched = ranked.length > 0;

  if (my) {
    const intro = GREETING.test(text)
      ? 'မင်္ဂလာပါ! FoodDash Assistant ပါ။ ဒီနေ့ စားလို့ကောင်းမယ့် ဟင်းတွေပါ —'
      : matched
        ? wantsCheap
          ? 'စျေးအသက်သာဆုံး ရွေးချယ်စရာတွေပါ —'
          : 'သင်ရှာနေတာနဲ့ ကိုက်တဲ့ ဟင်းတွေပါ —'
        : 'အတိအကျ မတွေ့ပေမဲ့ ဒါတွေကို စမ်းကြည့်ပါ —';
    return `${intro}\n${lines.join('\n')}\n\nဆိုင်နာမည်ကို Discover မှာ ရှာပြီး မှာလို့ရပါတယ်။`;
  }
  const intro = GREETING.test(text)
    ? "Hi! I'm the FoodDash Assistant. Here are some good picks today:"
    : matched
      ? wantsCheap
        ? 'Here are the most affordable options:'
        : 'Here is what matches on FoodDash:'
      : "I couldn't find that exactly, but you might like:";
  return `${intro}\n${lines.join('\n')}\n\nSearch the restaurant on Discover to order.`;
}
