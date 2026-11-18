# LocalLink — Business Listing Platform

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

The supplied Neon connection is stored only in the ignored `server/.env`. For another machine, copy `server/.env.example` to `server/.env`, then set `DATABASE_URL` and a strong `JWT_SECRET`.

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
- `GET /api/businesses?search=Dhaka&limit=20&offset=0` — starter searchable business list

Empty module directories mark the next implementation areas. Add each feature's route, controller, service, and repository only when that feature is developed.

## Security note

Never commit `server/.env`. The demo seed password is deliberately not usable for authentication; create real users through an auth endpoint that hashes passwords with `bcryptjs`.

