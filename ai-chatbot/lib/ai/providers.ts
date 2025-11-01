import { gateway } from "@ai-sdk/gateway";

import {
  customProvider,
  extractReasoningMiddleware,
  wrapLanguageModel,
} from "ai";
import { isTestEnvironment } from "../constants";
import { createDenoLanguageModel } from "./providers-deno";

export const myProvider = isTestEnvironment
  ? (() => {
      const {
        artifactModel,
        chatModel,
        reasoningModel,
        titleModel,
      } = require("./models.mock");

      return customProvider({
        languageModels: {
          "chat-model": chatModel,
          "chat-model-reasoning": reasoningModel,
          "title-model": titleModel,
          "artifact-model": artifactModel,
        },
      });
    })()
  : customProvider({
      languageModels: {
        "chat-model": createDenoLanguageModel("xai/grok-2-vision-1212") as any,
        "chat-model-reasoning": wrapLanguageModel({
          model: createDenoLanguageModel("xai/grok-3-mini") as any,
          middleware: extractReasoningMiddleware({ tagName: "think" }),
        }),
        "title-model": createDenoLanguageModel("xai/grok-2-1212") as any,
        "artifact-model": createDenoLanguageModel("xai/grok-2-1212") as any,
      },
    });
