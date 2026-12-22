import { fetchTrendingCandidates, recordAnalyticsEvents } from './analytics.repository.js';
import { fetchOwnedProductHistory, fetchOwnerDashboard } from './owner-dashboard.repository.js';
import { rankTrendingBusinesses } from './trending.scoring.js';

const FACTOR_DESCRIPTIONS = {
  visits: 'Most visited virtual shops from Businesses and Map directories',
  clickRate: 'Click-through rate (clicks vs impressions) from Businesses page',
  websiteViews: 'Engaged virtual shop views and external website visits',
  interactions: 'Bookmarks, recommendations, shares, contact actions, and searches',
  groceryOrdering: 'Grocery item requests, fulfilled orders, and ordered units',
  momentumAndQuality: 'Last 24h momentum, active listings depth, and verified status',
};

export function createAnalyticsController({
  recordEvents = recordAnalyticsEvents,
  fetchCandidates = fetchTrendingCandidates,
  getDashboard = fetchOwnerDashboard,
  getProductHistoryRows = fetchOwnedProductHistory,
} = {}) {
  return {
    async trackEvents(request, response, next) {
      try {
        const payload = request.validated.body;
        const events = 'events' in payload ? payload.events : [payload];
        const recorded = await recordEvents(events, { userId: request.user?.sub || null });
        response.status(201).json({ recorded });
      } catch (error) {
        next(error);
      }
    },

    async getTrending(request, response, next) {
      try {
        const { window, category, area, search, sort, limit, includeUnvisited } = request.validated.query;
        const { rows, filters } = await fetchCandidates({ window, category, area, search });
        const { items, summary } = rankTrendingBusinesses(rows, { sort, includeUnvisited });

        response.json({
          window,
          sort,
          generatedAt: new Date().toISOString(),
          weights: FACTOR_DESCRIPTIONS,
          summary,
          filters,
          data: items.slice(0, limit),
        });
      } catch (error) {
        next(error);
      }
    },

    async getOwnerDashboard(request, response, next) {
      try {
        const { window, businessId, lowStockThreshold } = request.validated.query;
        const result = await getDashboard({
          ownerId: request.user.sub,
          window,
          businessId: businessId || null,
          lowStockThreshold,
        });
        if (result?.notFound) {
          return response.status(404).json({ message: 'Business not found.' });
        }
        response.json(result);
      } catch (error) {
        next(error);
      }
    },

    async getProductHistory(request, response, next) {
      try {
        const { productId } = request.validated.params;
        const result = await getProductHistoryRows(request.user.sub, productId);
        if (!result) {
          return response.status(404).json({ message: 'Product not found.' });
        }
        response.json(result);
      } catch (error) {
        next(error);
      }
    },
  };
}

const defaultController = createAnalyticsController();
export const trackEvents = defaultController.trackEvents;
export const getTrending = defaultController.getTrending;
export const getOwnerDashboard = defaultController.getOwnerDashboard;
export const getProductHistory = defaultController.getProductHistory;
