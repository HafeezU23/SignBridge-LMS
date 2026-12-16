import mongoose, { Schema, type Model } from "mongoose";

/** Used DPoP proof ids. A proof can be used once (replay protection); rows expire after 2 minutes. */
const dpopJtiSchema = new Schema(
  {
    jti: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: "identity_dpop_jtis", versionKey: false }
);

dpopJtiSchema.index({ jti: 1 }, { unique: true });
dpopJtiSchema.index({ createdAt: 1 }, { expireAfterSeconds: 120 });

export const DpopJtiModel: Model<{ jti: string; createdAt: Date }> =
  mongoose.models.identity_DpopJti || mongoose.model("identity_DpopJti", dpopJtiSchema);
