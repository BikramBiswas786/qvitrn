import { createServerFn } from "@tanstack/react-start";
import { TOPIC_ID } from "@/lib/qvitrn/constants";

const ACCOUNT = /^0\.0\.[1-9][0-9]{0,9}$/;

export const submitUserTopic = createServerFn({ method: "POST" })
  .validator((data: { accountId: string; keyHex: string; message: string }) => {
    if (!data || !ACCOUNT.test(data.accountId || "")) throw new Error("Use a testnet account id, 0.0.123.");
    const keyHex = (data.keyHex || "").replace(/^0x/, "").trim();
    if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) throw new Error("The wallet key is not a 32-byte hex key.");
    if (typeof data.message !== "string" || data.message.length < 2 || data.message.length > 6000) {
      throw new Error("The topic message is missing or too large.");
    }
    return { accountId: data.accountId, keyHex, message: data.message };
  })
  .handler(async ({ data }) => {
    const { submitTopicWithKey } = await import("./user-topic.server");
    return submitTopicWithKey(data);
  });
