import { env } from '../../config/env.js';
import {
  clearAssistantHistory,
  createAssistantConversation,
  deleteAssistantConversation,
  getAssistantConversation,
  listAssistantConversations,
  loadAssistantHistory,
  renameAssistantConversation,
  runToolCallingAssistant,
  saveAssistantExchange,
} from './assistant.service.js';
import { TOOL_NAMES } from './assistant.tools.js';

export function createAssistantController({
  apiKey = env.GEMINI_API_KEY,
  model = env.GEMINI_MODEL,
  runAssistant = runToolCallingAssistant,
  loadHistory = loadAssistantHistory,
  saveExchange = saveAssistantExchange,
  clearHistoryRows = clearAssistantHistory,
  listConversations = listAssistantConversations,
  createConversationRow = createAssistantConversation,
  getConversationRow = getAssistantConversation,
  renameConversationRow = renameAssistantConversation,
  deleteConversationRow = deleteAssistantConversation,
} = {}) {
  return {
    status(_request, response) {
      const llmEnabled = Boolean(apiKey && String(apiKey).trim());
      response.json({
        llmEnabled,
        provider: llmEnabled ? 'gemini' : 'local_tools',
        model: llmEnabled ? model : null,
        tools: TOOL_NAMES,
      });
    },

    async conversations(request, response, next) {
      try {
        const data = await listConversations(request.user.sub);
        response.json({ data });
      } catch (error) {
        next(error);
      }
    },

    async createConversation(request, response, next) {
      try {
        const title = request.validated?.body?.title || 'New chat';
        const conversation = await createConversationRow(request.user.sub, title);
        response.status(201).json({ conversation });
      } catch (error) {
        next(error);
      }
    },

    async getConversationMessages(request, response, next) {
      try {
        const { conversationId } = request.validated.params;
        const conversation = await getConversationRow(request.user.sub, conversationId);
        if (!conversation) {
          return response.status(404).json({ message: 'Conversation not found.' });
        }
        const data = await loadHistory(request.user.sub, { conversationId, limit: 100 });
        response.json({ conversation, data });
      } catch (error) {
        next(error);
      }
    },

    async renameConversation(request, response, next) {
      try {
        const { conversationId } = request.validated.params;
        const { title } = request.validated.body;
        const conversation = await renameConversationRow(request.user.sub, conversationId, title);
        if (!conversation) {
          return response.status(404).json({ message: 'Conversation not found.' });
        }
        response.json({ conversation });
      } catch (error) {
        next(error);
      }
    },

    async deleteConversation(request, response, next) {
      try {
        const { conversationId } = request.validated.params;
        const deleted = await deleteConversationRow(request.user.sub, conversationId);
        if (!deleted) {
          return response.status(404).json({ message: 'Conversation not found.' });
        }
        response.json({ deleted: true });
      } catch (error) {
        next(error);
      }
    },

    async history(request, response, next) {
      try {
        const conversationId = request.validated?.query?.conversationId || null;
        if (conversationId) {
          const conversation = await getConversationRow(request.user.sub, conversationId);
          if (!conversation) {
            return response.status(404).json({ message: 'Conversation not found.' });
          }
          const messages = await loadHistory(request.user.sub, { conversationId, limit: 100 });
          return response.json({ conversation, data: messages });
        }
        const messages = await loadHistory(request.user.sub, { limit: 40 });
        response.json({ data: messages });
      } catch (error) {
        next(error);
      }
    },

    async clearHistory(request, response, next) {
      try {
        await clearHistoryRows(request.user.sub);
        response.json({ cleared: true });
      } catch (error) {
        next(error);
      }
    },

    async ask(request, response, next) {
      try {
        const { question, history = [], conversationId = null } = request.validated.body;
        const userId = request.user?.sub || null;

        let effectiveConversationId = null;
        let effectiveHistory = history;

        if (userId) {
          if (conversationId) {
            const existing = await getConversationRow(userId, conversationId);
            if (!existing) {
              return response.status(404).json({ message: 'Conversation not found.' });
            }
            effectiveConversationId = existing.id;
            try {
              const stored = await loadHistory(userId, { conversationId: existing.id, limit: 8 });
              effectiveHistory = stored.map((row) => ({ role: row.role, content: row.content }));
            } catch (error) {
              console.error('Could not load assistant history:', error.message);
            }
          } else {
            // Fresh thread: keep context isolated so unrelated chats don't bleed in.
            effectiveHistory = [];
          }
        }

        const result = await runAssistant({
          question,
          history: effectiveHistory,
          userId,
          apiKey,
          model,
        });

        let savedMessage = null;
        if (userId) {
          try {
            savedMessage = await saveExchange(userId, question, result, {
              conversationId: effectiveConversationId,
            });
          } catch (error) {
            console.error('Could not persist assistant exchange:', error.message);
          }
        }

        response.json({
          ...result,
          id: savedMessage?.id || null,
          conversationId: savedMessage?.conversation?.id || effectiveConversationId,
          conversation: savedMessage?.conversation || null,
          createdAt: savedMessage?.created_at || new Date().toISOString(),
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

const defaultController = createAssistantController();
export const getAssistantStatus = defaultController.status;
export const getAssistantConversations = defaultController.conversations;
export const createConversation = defaultController.createConversation;
export const getConversationMessages = defaultController.getConversationMessages;
export const renameConversation = defaultController.renameConversation;
export const deleteConversation = defaultController.deleteConversation;
export const getAssistantHistory = defaultController.history;
export const clearHistory = defaultController.clearHistory;
export const askAssistant = defaultController.ask;
