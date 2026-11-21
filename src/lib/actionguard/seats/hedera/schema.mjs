/** Hedera Action Guard evidence schema. A new topic is not created here. */
import { seatTopicId } from "./config.mjs";

export const ACTION_GUARD_SCHEMA = "qv-action-guard-anchor@2";
export const LEGACY_ACTION_GUARD_SCHEMA = "qv-action-guard-anchor@1";
export const RAIL_SCHEMA = "q-vitrn/rail@1";

export function actionGuardTopicId() {
  return seatTopicId();
}
