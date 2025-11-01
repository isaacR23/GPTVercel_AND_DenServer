import type { ArtifactKind } from "./types.ts";

/**
 * Tool definition for creating documents (artifacts)
 * Used by OpenAI to decide when to create text or code artifacts
 */
export const createDocumentTool = {
  type: "function" as const,
  function: {
    name: "createDocument",
    description: "Create a document for a writing or content creation activity. Use this when the user requests essays, articles, code snippets, programs, or any structured content generation.",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "The title of the document or artifact to create",
        },
        kind: {
          type: "string",
          enum: ["text", "code", "sheet"],
          description: "The type of artifact to create. Use 'text' for essays, articles, emails, documentation. Use 'code' for code snippets, functions, or programs. Use 'sheet' for spreadsheets, tables, or data analysis.",
        },
      },
      required: ["title", "kind"],
    },
  },
};

/**
 * Tool definition for updating existing documents (artifacts)
 */
export const updateDocumentTool = {
  type: "function" as const,
  function: {
    name: "updateDocument",
    description: "Update an existing document or artifact with new content based on the user's request.",
    parameters: {
      type: "object",
      properties: {
        documentId: {
          type: "string",
          description: "The ID of the document to update",
        },
        description: {
          type: "string",
          description: "A description of what changes or updates to make to the document",
        },
      },
      required: ["documentId", "description"],
    },
  },
};

/**
 * Export all artifact tools for use in OpenAI API calls
 */
export const artifactTools = [createDocumentTool, updateDocumentTool];

/**
 * Type-safe artifact tool call arguments
 */
export interface CreateDocumentArgs {
  title: string;
  kind: ArtifactKind;
}

export interface UpdateDocumentArgs {
  documentId: string;
  description: string;
}
