import { z } from 'zod';

export const contactFields = {
  phone: z.string().trim().max(20).regex(/^\+?\d(?:[ -]?\d){6,14}$/),
  address: z.string().trim().min(3).max(100),
  city: z.string().trim().min(2).max(50),
  postcode: z.string().trim().regex(/^\d{4}$/),
};

export const demoPayment = z.object({
  channel: z.enum(['bKash', 'Nagad', 'Visa', 'Mastercard']),
  outcome: z.enum(['simulated', 'failed', 'cancelled']),
});
