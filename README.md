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

## Service history and salary

Run `npm run db:migrate` to apply `020_service_history.sql`, `021_salary_payments.sql` and `022_salary_demos.sql`. The app calculates wages in BDT, records cash payments and supports free online simulations.

1. **Owner** — Open **Profile → Edit profile** on the business card. Set the service seat limit and click **Save settings**. Enter another registered account’s email, choose a free seat, enter the hourly rate and send the invitation.
2. **Employee** — Accept the invitation in **Services** or through notifications. Use **Clock in at store** or **Selling products** to record work. Use **Clock out** for a break or when leaving, even if the browser will be closed. Availability alone is unpaid.
3. **Bookings** — Accept a booking and press **Customer present** to start the timer. Press **Completed** or let it expire. The customer timer pauses any store or sales clock and that clock resumes at completion. Only one business can count a person's time at once.
4. **Profile → Service history** shows assignments, work hours and daily entries. Each assignment starts private. Turning on its public history adds a link at the shop showing completed service dates and durations, plus total experience. Pay, phone numbers, customer identities and precise shift times are excluded. Switch off sharing to disable the link. A downloaded PNG stays with whoever received it.
5. **Share card** uses the device share sheet when available. **Download PNG** saves the same experience summary for upload to social media. Both work without publishing the history.
6. **Owner → Profile → See employee records** opens that business's staff list. Choose a person by name or email, then a monthly card and a date. The current and previous months are always shown, with older months when there is recorded work. Refresh for a new calculation while a clock is running. Rate changes apply to future work after clock-out.

### How the salary is calculated

The database records a single time period for each activity and saves the rate with it. `server/src/modules/service-people/work-report.js` splits time at midnight in Dhaka. Daily pay is the sum of each period's hourly rate multiplied by its worked seconds divided by 3,600, rounded once to the nearest poisha. Monthly pay is the sum of daily pay. Earlier records use the minutes and rate already saved. For example, 45 minutes at the store plus 15 minutes serving a customer at ৳120 per hour earns ৳120.

### Paying a worker

Open **See employee records**, choose the worker and month, then click **Pay salary**. The owner can pay the full outstanding amount for completed work. An ongoing shift appears in the monthly estimate and becomes payable after clock-out. Later work in the same month creates a new balance. Salary has no delivery fee or shopping service charge.

- **Simulate salary** lets the business owner demonstrate checkout for an accepted worker, even with zero hours or wages. In local demo mode, edit **Demo earnings** (defaults to ৳500), pick a test channel or cash, and choose **Simulate success**. The worker receives an in-app notification and a printable demo receipt. Repeat as needed. The API stores examples separately in `salary_demos`, leaving actual hours, wages and payments unchanged.
- **Cash salary** records money already handed to the worker. Confirm the amount before recording it. Only this option reduces the amount owed.
- **SSLCommerz · Sandbox** shares the checkout settings below. In local demo mode choose bKash, Nagad, Visa or Mastercard and simulate success, failure or cancellation. A successful test covers those hours once. Both online modes leave actual cash due and transfer no funds.
- **Profile → Salary history** shows your own cash payments and successful simulations across businesses, newest first. Filter by business or open a receipt to print it. Only recorded cash counts toward the total. Receipts also appear in **My service history** and the owner's employee records. The worker receives an in-app notification for cash payments and successful simulations. Rates, outstanding balances and failed attempts stay with the owner. Public experience cards never include salary data.

`server/src/modules/service-people/salary.js` recalculates the balance from completed work and prior payments. `salary.routes.js` handles checkout and sandbox callbacks under `/api/payments/salary`. The integration test uses temporary tables, mocks the gateway and rolls back example shifts and payments. Set `$env:SERVICE_HISTORY_TEST_DB='1'` before running `npm.cmd test` to include it.

## Payments

Run `npm run db:migrate` to install migrations 018 and 019, then `npm run dev`. The local demo requires no payment account or SDK.

### Shopping and order history

1. Sign in and open another owner's shop. Select **Add to cart** on one or more products. **Request** still sends a separate request to the owner without placing an order.
2. Open **Cart** to change quantities or remove items. Each account has its own cart in this browser. Each shop has its own checkout, delivery fee and invoice. Other shops' items stay in the cart.
3. Enter a phone number and delivery address at checkout. Two ৳50 items cost ৳100 plus a ৳2 service charge and one ৳60 delivery fee, for a total of ৳162. The service charge applies to the merchandise only.
4. Choose cash or **SSLCommerz · Sandbox**. Without gateway credentials in development, selecting the latter opens a local simulator. Pick bKash, Nagad, Visa or Mastercard and choose **Continue to demo**. Simulated success creates a real order record, deducts inventory and sends notifications. It is labeled **Simulated** and transfers no money. Failure or cancellation keeps the items in the cart. Use test shops and data for demos.
5. Open **Profile → Order history → Personal orders** to see purchases, shop names, order status and printable invoices. Under **Business orders**, the filter starts at **All businesses**. Select a business to narrow the list. The **Business orders** button on an individual shop opens only that shop’s history.
6. After delivery, only the shop owner can mark an order delivered. For cash orders, confirm only after collecting cash. This marks the payment paid and notifies the customer. A demo stays simulated. Admins can open **Admin transactions** to see all attempts.

### Optional SSLCommerz sandbox

1. [Register a free test store](https://developer.sslcommerz.com/registration/). Add its `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD` to the existing ignored `server/.env`. Keep `SSLCOMMERZ_IS_SANDBOX=true`. Setting it to false disables online payments. This project never uses the live gateway.
2. Set `SERVER_PUBLIC_URL` to an HTTPS address that reaches the Express server on port 5000, with no `/api` suffix. For a temporary demo with [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), run `cloudflared tunnel --url http://localhost:5000` and use the printed HTTPS URL. This makes the API reachable over the internet. Use a test database and stop the tunnel after the demo.
3. Keep `CLIENT_URL=http://localhost:5173` when using the same computer for checkout. Restart the API after changing `.env`. Use test contact details and the [official sandbox payment options](https://sandbox.sslcommerz.com/docs). Totals must be between ৳10 and ৳500,000 for online checkout.

### Code walkthrough

- **Change the fees** in `server/src/modules/payments/constants.js` using `SERVICE_CHARGE_RATE` and `DELIVERY_FEE`. Both preview and checkout call `calculateTotals`. Invoices use the stored amounts, so earlier totals stay intact.
- **Follow an order** in `payments.service.js`. The API reads product prices from PostgreSQL, verifies all items belong to one shop and records a transaction. A new checkout after a failure creates a fresh order and attempt. No stock is deducted for failed, cancelled or unverified gateway payments.
- **Check a payment** in `sslcommerz.js`. The success callback and server notification (IPN) both use the [order validation API](https://sandbox.sslcommerz.com/doc/v4/order-validation.html). Only a matching validation can change the transaction to paid. A conditional database update ensures stock and notifications are processed once. If another sale used the last unit during online payment, the paid order stays pending for the shop to resolve and both parties are alerted.
- **Change the screens** in `client/src/features/payments`. Checkout and the printable invoice share `PaymentSummary.jsx`.

To test both methods without a gateway account, run the following in PowerShell from the project root. The integration test uses temporary PostgreSQL tables, rolls back all test rows and simulates gateway responses.

```powershell
$env:PAYMENT_TEST_DB = '1'
npm.cmd test
Remove-Item Env:PAYMENT_TEST_DB
```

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

