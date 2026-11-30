
# WedPlan - Backend API

This repository contains the Express.js backend API for WedPlan, a wedding planning platform where customers can discover wedding services, vendors can manage their services and bookings, and administrators can control platform operations.

## Project Links

- Live Website: YOUR_LIVE_WEBSITE_URL
- Client Repository: YOUR_CLIENT_GITHUB_REPOSITORY_URL
- Server Repository: YOUR_SERVER_GITHUB_REPOSITORY_URL

## Backend Features

### Service Management
- Retrieve available wedding services.
- Retrieve service details.
- Create new services.
- Update existing services.
- Delete services where authorized.
- Manage service approval status.
- Manage service availability.
- Retrieve vendor-specific services.

### Booking Management
- Create customer booking requests.
- Retrieve booking information.
- Retrieve customer bookings.
- Retrieve vendor booking requests.
- Accept booking requests.
- Reject booking requests.
- Cancel eligible bookings.
- Validate booking ownership and permissions.

### Admin Management
- Retrieve registered users.
- Manage customer and vendor accounts.
- Block or unblock users.
- Retrieve pending services.
- Approve or reject submitted services.
- Manage platform operations.
- View subscription transaction information.

### Authentication and Authorization
- Protected API endpoints.
- Role-based authorization.
- Customer, Vendor, and Admin permissions.
- Server-side authentication verification.
- Resource ownership validation.
- Secure API access.

### Subscription and Payment
- Stripe Checkout integration support.
- Stripe Test Mode payment processing.
- Premium vendor subscriptions.
- Stripe webhook event handling.
- Transaction management.
- Subscription status synchronization.
- Premium access verification.

## Technology Stack

- Node.js
- Express.js
- MongoDB
- Better Auth integration
- JSON Web Token (JWT), where used by the existing authentication implementation
- Stripe
- dotenv

## Project Structure

```text
wedplan-server/
├── src/
│   ├── config/
│   ├── middleware/
│   ├── routes/
│   ├── ...
│   └── index.js
├── package.json
└── README.md
```

## Database Collections

WedPlan uses MongoDB for application data.

### Users
Stores user account information and role-related information managed by the authentication system.

### Services
Stores wedding service information, including:
- Vendor ID
- Service name
- Category
- Description
- Price
- Location
- Images
- Approval status
- Availability status
- Creation date

### Bookings
Stores customer booking requests, including:
- Service ID
- Customer ID
- Vendor ID
- Event date
- Event location
- Booking status
- Creation date

### Transactions
Stores Premium subscription payment information, including:
- Vendor ID
- Plan
- Amount
- Currency
- Stripe Checkout Session ID
- Stripe Subscription ID
- Payment status
- Creation date

## Installation and Setup

### Prerequisites
- Node.js
- npm
- MongoDB database
- Required authentication configuration
- Stripe Test Mode credentials

### 1. Clone the Repository

```bash
git clone YOUR_SERVER_GITHUB_REPOSITORY_URL
```

### 2. Navigate to the Project

```bash
cd wedplan-server
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env` file in the server root directory.

Add the environment variables required by the existing backend source code.

Example configuration:

```env
MONGO_DB_URI=
MONGO_DB_NAME=

BETTER_AUTH_SECRET=
JWT_SECRET=

STRIPE_SECRET_KEY=
STRIPE_PREMIUM_PRICE_ID=
STRIPE_WEBHOOK_SECRET=

CLIENT_URL=
PORT=5000
```

Important:
- Use the exact variable names referenced in the server source code.
- Some variables may be optional depending on the backend implementation.
- Never expose actual secret values.
- Never commit `.env` to GitHub.

### 5. Run the Development Server

```bash
npm run dev
```

The backend normally runs at:

```text
http://localhost:5000
```

## API Route Groups

The backend includes the following main route groups:

### Services

```text
/services
```

Handles wedding service-related operations.

### Bookings

```text
/bookings
```

Handles customer booking requests and vendor booking management.

### Admin

```text
/admin
```

Handles administrative operations such as user management and service approval.

Check the actual route files for the complete endpoint list and supported HTTP methods.

## Authentication and Authorization

- Verify authentication before accessing protected endpoints.
- Validate user roles on the server.
- Separate Customer, Vendor, and Admin permissions.
- Verify resource ownership before updates and deletions.
- Reject unauthorized requests.
- Validate incoming request data.
- Use appropriate HTTP status codes.

## Stripe Payment Integration

WedPlan uses Stripe Checkout in Test Mode for Premium vendor subscriptions.

Payment workflow:

1. Vendor requests a Premium upgrade.
2. The application creates a Stripe Checkout Session using trusted server-side configuration.
3. Vendor completes payment through Stripe Checkout.
4. Stripe sends payment events to the configured webhook endpoint.
5. The application verifies the webhook signature.
6. The transaction record is updated.
7. Premium access is activated only after verified successful payment confirmation.

Important security requirements:

- Keep Stripe secret keys on the server.
- Verify webhook signatures.
- Do not trust frontend success redirects.
- Handle duplicate webhook events safely.
- Do not activate Premium for failed or expired payments.

## Running the Complete Project

Start the Express backend:

```bash
npm run dev
```

The backend normally runs at:

```text
http://localhost:5000
```

Start the Next.js client separately:

```bash
cd wedplan-client
npm run dev
```

The frontend normally runs at:

```text
http://localhost:3000
```

Make sure the client API configuration, CORS settings, and backend URL are configured correctly.

## Security

- Store sensitive credentials in environment variables.
- Never commit `.env` files.
- Validate API request data.
- Protect private endpoints.
- Verify user roles and resource ownership.
- Secure payment processing with Stripe webhook signature verification.
- Never allow an unverified payment to activate Premium.

## Assignment Submission Checklist

- [ ] Add the live website URL.
- [ ] Add the client GitHub repository URL.
- [ ] Add the server GitHub repository URL.
- [ ] Verify database configuration.
- [ ] Verify authentication and authorization.
- [ ] Test service APIs.
- [ ] Test booking APIs.
- [ ] Test admin APIs.
- [ ] Test Stripe Checkout in Test Mode.
- [ ] Verify Stripe webhook processing.
- [ ] Ensure environment secrets are not committed.
