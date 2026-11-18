import { findBusinesses } from './business.repository.js';

export async function listBusinesses(request, response, next) {
  try {
    const businesses = await findBusinesses(request.validated.query);
    response.json({ data: businesses });
  } catch (error) {
    next(error);
  }
}

