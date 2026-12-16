import type { Types } from "mongoose";
import { DeviceModel, type IDevice } from "../models/device.model.js";

export const makeDeviceRepository = () => {
  const findForUser = (userId: Types.ObjectId | string) => DeviceModel.findOne({ userId }).lean<IDevice>().exec();

  /** Makes `jkt` the user's one device (replacing any other). Returns the device it replaced, if different. */
  const setDevice = async (
    userId: Types.ObjectId | string,
    data: { jkt: string; label?: string | null; userAgent?: string | null; ipAddress?: string | null }
  ): Promise<IDevice | null> => {
    const now = new Date();
    const before = await DeviceModel.findOneAndUpdate(
      { userId },
      { $set: { ...data, lastUsedAt: now }, $setOnInsert: { userId } },
      { upsert: true, returnDocument: "before" }
    )
      .lean<IDevice>()
      .exec();
    if (before && before.jkt !== data.jkt) {
      await DeviceModel.updateOne({ userId }, { $set: { registeredAt: now } }).exec();
      return before;
    }
    return null;
  };

  const touch = (userId: Types.ObjectId | string) => DeviceModel.updateOne({ userId }, { $set: { lastUsedAt: new Date() } }).exec();

  const removeForUser = (userId: Types.ObjectId | string) => DeviceModel.deleteOne({ userId }).exec();

  return Object.freeze({ findForUser, setDevice, touch, removeForUser });
};

export type DeviceRepository = ReturnType<typeof makeDeviceRepository>;
export const deviceRepository = makeDeviceRepository();
