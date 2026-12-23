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

## Account passwords

Run the database migrations before starting the updated API. Migration 022 adds the recovery and session state table. Existing accounts start at session version zero. Configure the existing Gmail sender as described below. Keep control of each account’s registered mailbox, including the administrator mailbox.

* After one failed sign-in, choose **Forgot password?** under the password field. Check the displayed address and choose **Send code**. To correct the address, return to sign-in. Only the account’s stored sign-in email can receive a code. Business verification emails are separate.
* Enter the latest six-digit code and the new password twice. Codes last ten minutes and allow five attempts. You can request a new code after one minute, up to five sends per hour per account. After a reset, sign in again.
* While signed in, use **Profile → Edit profile → Change password**. Enter the new password twice. Your current session authorizes this action without an email code or old password. This browser stays signed in. Both password flows invalidate previous tokens and outstanding codes.

Run `node --test server/test/password-recovery.test.js` from the project root to exercise recovery against an in-memory PostgreSQL database and simulated Gmail.

## Business photo previews

Run `npm run db:migrate` when updating an existing installation. Migration 014 adds a WebP preview column. The migration command fills missing previews for existing uploads and keeps the original photos. New uploads get a preview when saved. Published shops use versioned image URLs with a one-day browser cache. Private previews travel with the authorized shop response.

## Business verification

Run `npm.cmd run db:migrate` before starting the API. Migration 013 clears legacy verification badges once and preserves published and suspended shops. New shops start as private drafts. The owner can return to **Profile → Verify Business** to finish a draft or correct a rejected submission.

### Connect the Gmail sender

The API uses one authorized Gmail mailbox for outgoing codes. Business owners enter their own Gmail address on the site. They never enter a Google password or grant mailbox access to Local Listing.

1. Enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) for your Google Cloud project. Configure OAuth consent for the sender account and add it as a test user if the app is in testing.
2. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), create a **Desktop app** OAuth client. Download its JSON file outside the repository.
3. Run the following command from the project root in PowerShell. Replace the example path with the downloaded file.

   ```powershell
   node server/scripts/authorize-gmail.js "C:\path\to\client_secret.json"
   ```

4. Open the link printed in the terminal. Sign in as the sending mailbox and grant [Gmail send access](https://developers.google.com/workspace/gmail/api/auth/scopes). The helper listens on the local loopback address for five minutes. It saves `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` and `GMAIL_REFRESH_TOKEN` in the ignored `server/.env` file. Keep those credentials private. Restart the API after authorization.
5. Use **Profile → Create Business → Verify Business**. Enter a Gmail address, request a code and confirm it. If Gmail authorization expires, repeat the helper and restart the API. The server never returns codes to the browser.

The code expires in ten minutes, allows five attempts and can be resent after one minute. Email confirmation is valid for one hour to submit the application. Use localhost or HTTPS for the camera and live location. Provide a trade license photo, one to three shop photos and current device coordinates. Photos must be JPEG, PNG or WebP up to 8 MB each. The application retains the most recent submission per shop in PostgreSQL, including its photos and coordinates. A resubmission replaces the previous evidence. These fields are available only to the main admin through the review API. Device coordinates are provided by the browser and need manual review.

The main admin opens **Verification** to review the queue. Approval publishes the shop. Rejection keeps it private and sends the required explanation to the owner's notifications. On public shop pages the admin can also verify a legacy shop, inspect its latest submission or revoke its badge. Revocation leaves the shop listed. Suspension is a separate moderation action.

Run the integration test from the project root with a migrated database. It uses temporary tables, rolls back its changes and simulates both Google endpoints without sending email.

```powershell
$env:VERIFICATION_TEST_DB = '1'
npm.cmd test
```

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

