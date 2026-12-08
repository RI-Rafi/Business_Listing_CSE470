import {
  countUnreadMessages,
  fetchConversationForMember,
  fetchMessagesAndMarkRead,
  findOrCreateConversation,
  insertMessage,
  listUserConversations,
} from './chat.repository.js';

export function createChatController({
  openOrCreate = findOrCreateConversation,
  listForUser = listUserConversations,
  getConversation = fetchConversationForMember,
  getMessagesAndMark = fetchMessagesAndMarkRead,
  createMessage = insertMessage,
  unreadCountForUser = countUnreadMessages,
} = {}) {
  return {
    async openConversation(request, response, next) {
      try {
        const { businessId, productId = null } = request.validated.body;
        const result = await openOrCreate({
          businessId,
          productId,
          customerId: request.user.sub,
        });
        if (result.error) {
          return response.status(result.error.status).json({ message: result.error.message });
        }
        response.status(200).json({
          conversation: result.conversation,
          messages: result.messages,
        });
      } catch (error) {
        next(error);
      }
    },

    async listConversations(request, response, next) {
      try {
        const { businessId, productId } = request.validated.query;
        const conversations = await listForUser(request.user.sub, { businessId, productId });
        response.json({ data: conversations });
      } catch (error) {
        next(error);
      }
    },

    async getMessages(request, response, next) {
      try {
        const { conversationId } = request.validated.params;
        const conversation = await getConversation(conversationId, request.user.sub);
        if (!conversation) {
          return response.status(404).json({ message: 'Conversation not found.' });
        }
        const messages = await getMessagesAndMark(conversationId, request.user.sub);
        response.json({ conversation, messages });
      } catch (error) {
        next(error);
      }
    },

    async sendMessage(request, response, next) {
      try {
        const { conversationId } = request.validated.params;
        const { body } = request.validated.body;
        const result = await createMessage({
          conversationId,
          senderId: request.user.sub,
          body,
        });
        if (result.error) {
          return response.status(result.error.status).json({ message: result.error.message });
        }
        response.status(201).json({ message: result.message });
      } catch (error) {
        next(error);
      }
    },

    async getUnreadCount(request, response, next) {
      try {
        const count = await unreadCountForUser(request.user.sub);
        response.json({ count });
      } catch (error) {
        next(error);
      }
    },
  };
}

const defaultController = createChatController();
export const openConversation = defaultController.openConversation;
export const listConversations = defaultController.listConversations;
export const getMessages = defaultController.getMessages;
export const sendMessage = defaultController.sendMessage;
export const getUnreadCount = defaultController.getUnreadCount;
