# Local Listing — Business Listing Platform

A React, Express, and PostgreSQL starter for the CSE470 business-listing project. It supports the domain described in the functional requirements: customer and business accounts, virtual shops, product listings, service bookings, reviews, bookmarks, orders, notifications, and chat.

## Stack

- React 19 with Vite
- Express 5 REST API
- PostgreSQL on Neon using `pg`
- Zod request and environment validation
- npm workspaces for one-command local development

## Setup

Requirements: Node.js 20.19+ or 22.12+ and npm.

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Then open `http://localhost:5173`. The API runs at `http://localhost:5000`, and its database health endpoint is `http://localhost:5000/api/health`.

Create an owner account at `/register`, then sign in to open `/listings`. The listings workspace lets you create a business page and add products to it.

The supplied Neon connection is stored only in the ignored `server/.env`. For another machine, copy `server/.env.example` to `server/.env`, then set `DATABASE_URL` and a strong `JWT_SECRET`.

## Storing item photos

From the repository root, run `npm ci` and then `npm run db:migrate` with
`DATABASE_URL` in `server/.env` pointing to your PostgreSQL database. The
database role must be able to create tables. Migration
`006_product_photos.sql` creates `product_photos`. Each row holds the original
image bytes in `image_data` (PostgreSQL `BYTEA`), its MIME type, and a position
from 1 to 3. The product ID links each photo to its item and shop. Deleting
the item also removes its photos.

Owners can use **My Listings → List an item → Add a photo**, or **Edit item**
to add photos later. To remove a saved photo, select **Remove** under its thumbnail
and save the item. Cancel discards the selection. Select JPEG, PNG or WebP files up to 8 MiB and 64
megapixels each. Visitors can use **Inspect item** to browse and download the
originals. Clicking a photo opens the enlarged viewer with hover zoom on desktop.

Owners can select **Use as thumbnail** when listing or editing an item.
Migration `008_listing_thumbnails.sql` enables this selection. If no photo
is selected, the first available photo appears on the item card. A business
can upload a separate **Directory thumbnail** in its profile. The directory
uses the business photo by default.

## Folder structure

```text
.
├── client/
│   ├── src/
│   │   ├── api/             # Fetch client and API helpers
│   │   ├── components/      # Shared UI components
│   │   ├── context/         # React providers
│   │   ├── features/        # Pages/components grouped by feature
│   │   ├── hooks/           # Shared React hooks
│   │   └── styles/          # Global styles and design tokens
│   └── vite.config.js
├── server/
│   ├── scripts/             # Database migration and seed runners
│   └── src/
│       ├── config/          # Environment and database setup
│       ├── middleware/      # Validation and error handling
│       ├── modules/         # Feature-based route/controller/repository code
│       ├── routes/          # Top-level API router
│       ├── app.js           # Express configuration
│       └── server.js        # Database check and HTTP startup
└── database/
    ├── migrations/          # Versioned PostgreSQL schema
    └── seeds/               # Repeatable development data
```

## API routes included

- `GET /api/health` — confirms the API and database connection
- `POST /api/auth/register` and `POST /api/auth/login` ? create an owner account or sign in
- `GET /api/businesses/mine`, `POST /api/businesses`, and `POST /api/businesses/:id/products` ? manage your listings
- `GET /api/businesses?search=Dhaka&limit=20&offset=0` — starter searchable business list

Some empty module directories mark future implementation areas for the remaining marketplace features.

## Security note

Never commit `server/.env`. Owner accounts created through the registration form store passwords with `bcryptjs` hashing.

