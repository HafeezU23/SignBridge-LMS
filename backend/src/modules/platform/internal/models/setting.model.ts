import mongoose, { Schema, type Model } from "mongoose";

/** `settings` (SHARED with HunarHubApp): one row per key; a missing key uses the default. */
export interface ISetting {
  key: string;
  value: unknown;
}

const settingSchema = new Schema<ISetting>({ key: { type: String, required: true, unique: true }, value: Schema.Types.Mixed }, { timestamps: true, collection: "settings" });

export const SettingModel = (mongoose.models.platform_Setting as Model<ISetting>) || mongoose.model<ISetting>("platform_Setting", settingSchema);
