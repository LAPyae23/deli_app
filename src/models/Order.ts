import mongoose from 'mongoose';

const OrderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true },
    restaurantName: { type: String },
    restaurantId: { type: String },
    customerId: { type: String, index: true },
    customerName: { type: String, default: 'Customer' },
    status: { type: String, default: 'PENDING' },
    // Kitchen cooking time (minutes) — separate from rider travel
    prepTime: { type: Number, default: 15 },
    // Rider on-road travel time (minutes)
    travelMins: { type: Number, default: 15 },
    // When the kitchen accepted (status → PREPARING); the prep countdown runs from here.
    preparingAt: { type: Date },
    // When the rider actually collected the food (status → OUT_FOR_DELIVERY).
    // Accepting a dispatch only assigns the rider; it no longer means "out for delivery".
    pickedUpAt: { type: Date },
    restaurantCoords: {
      lat: { type: Number },
      lng: { type: Number },
    },
    riderId: { type: String },
    unassigned: { type: Boolean, default: true },
    riderName: { type: String },
    riderCoords: {
      lat: { type: Number },
      lng: { type: Number },
    },
    items: [
      {
        name: { type: String, required: true },
        category: {
          type: String,
          enum: ['Fast Food', 'Burmese', 'Drinks', 'Dessert'],
          default: 'Fast Food',
        },
        price: { type: Number, required: true },
        quantity: { type: Number, default: 1 },
        // Optional fields kept for cart / UI compatibility
        id: { type: String },
        options: { type: String },
        unitPrice: { type: Number },
        restaurantName: { type: String },
        image: { type: String },
        imageAlt: { type: String },
        note: { type: String },
      },
    ],
    totals: { type: mongoose.Schema.Types.Mixed },
    deliveryAddress: { type: mongoose.Schema.Types.Mixed },
    paymentMethod: { type: String },
    restaurantRating: { type: Number },
    riderRating: { type: Number },
    reviewComment: { type: String },
    rating: { type: Number, min: 1, max: 5 },
    review: { type: String },
    baseRiderFee: { type: Number },
    tipAmount: { type: Number, default: 0 },
    distanceKm: { type: Number, default: 3.5 },
    // Total end-to-end time ≈ prepTime + travelMins
    durationMins: { type: Number, default: 30 },
    customerOrderCount: { type: Number, default: 1 }, // Number of times this customer has ordered
    completedAt: { type: Date },
    discount: { type: Number, default: 0 },
    surgePrice: { type: Number, default: 0 },
    weather: {
      type: String,
      enum: ['Sunny', 'Rainy', 'Cloudy', 'Stormy'],
      default: 'Sunny',
    },
    /** 'open-meteo' once `weather` holds the real Yangon weather for the order's hour. */
    weatherSource: { type: String },
    vehicleType: {
      type: String,
      enum: ['Motorcycle', 'Bicycle', 'Car'],
      default: 'Motorcycle',
    },
    cancelReason: { type: String, default: '' },
    /** Customer asked for delivery at this time (null = as soon as possible). */
    scheduledFor: { type: Date, default: null },
    /** Loyalty points this order earned (set when delivered) and spent. */
    pointsEarned: { type: Number, default: 0 },
    pointsRedeemed: { type: Number, default: 0 },
    pointsValue: { type: Number, default: 0 },
    pointsRefunded: { type: Boolean, default: false },
    /** Group order this came from, and who owes what. */
    groupCode: { type: String, default: '' },
    groupShares: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

OrderSchema.index({ createdAt: -1 });
OrderSchema.index({ status: 1, createdAt: -1 });
OrderSchema.index({ customerId: 1, createdAt: -1 });
OrderSchema.index({ restaurantId: 1, createdAt: -1 });
OrderSchema.index({ restaurantName: 1, createdAt: -1 });
OrderSchema.index({ riderId: 1, status: 1, completedAt: -1 });
OrderSchema.index({ restaurantRating: 1 });
OrderSchema.index({ restaurantId: 1, status: 1, createdAt: -1 });
OrderSchema.index({ customerId: 1, status: 1, createdAt: -1 });
OrderSchema.index({ riderId: 1, status: 1, createdAt: -1 });
OrderSchema.index({ status: 1, unassigned: 1, createdAt: -1 });
OrderSchema.index({ status: 1, completedAt: -1 });

if (mongoose.models.Order) {
  delete mongoose.models.Order;
}

export default mongoose.model('Order', OrderSchema);
