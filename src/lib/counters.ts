/**
 * Atomic sequence numbers (e.g. order numbers). `countDocuments() + 1` gives
 * the same number to orders placed at the same moment; `$inc` on one counter
 * document cannot.
 */
import mongoose from 'mongoose';

const CounterSchema = new mongoose.Schema({ _id: { type: String }, seq: { type: Number, default: 0 } });
const Counter =
  (mongoose.models.Counter as mongoose.Model<{ _id: string; seq: number }>) ||
  mongoose.model('Counter', CounterSchema);

/** Next number for `name`. `start` gives the current highest number the first time. */
export async function nextSequence(name: string, start: () => Promise<number>): Promise<number> {
  const existing = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { new: true }).lean();
  if (existing) return existing.seq;
  const base = Math.max(0, await start());
  try {
    await Counter.create({ _id: name, seq: base });
  } catch {
    // Another request created it first; fall through to the increment.
  }
  const next = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { new: true }).lean();
  return next!.seq;
}
