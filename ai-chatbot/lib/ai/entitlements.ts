import type { UserType } from "@/app/(auth)/auth";
import type { ChatModel } from "./models";

type Entitlements = {
  maxMessagesPerDay: number;
  availableChatModelIds: ChatModel["id"][];
};

export const entitlementsByUserType: Record<UserType, Entitlements> = {
  guest: {
    maxMessagesPerDay: process.env.MAX_MESSAGES_PER_DAY_GUEST 
      ? parseInt(process.env.MAX_MESSAGES_PER_DAY_GUEST, 10) 
      : 20,
    availableChatModelIds: ["chat-model", "chat-model-reasoning"],
  },
  regular: {
    maxMessagesPerDay: process.env.MAX_MESSAGES_PER_DAY_REGULAR 
      ? parseInt(process.env.MAX_MESSAGES_PER_DAY_REGULAR, 10) 
      : 100,
    availableChatModelIds: ["chat-model", "chat-model-reasoning"],
  },
};
