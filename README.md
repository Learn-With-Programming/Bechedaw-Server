# Bechedaw.com — Community Buy & Sell Marketplace

**Project name:** Bechedaw.com

**Purpose:** A full-stack, role-based community marketplace where people can buy and sell pre-owned goods in a trusted, moderated, searchable environment. It supports Admin, Buyer, and Seller roles, seller verification, listing moderation, secure payments, reviews, dashboards/analytics, and an AI shopping assistant.

**Live URL:** Not deployed yet

## Key Features

- Role-based access control (RBAC) for `admin`, `user` (buyer), and `seller`.
- Secure authentication with BetterAuth, JWT, and protected admin registration.
- Seller approval workflow and admin listing moderation.
- Advanced listing search with filtering, sorting, and pagination.
- Orders lifecycle with separate order and payment status.
- Stripe payments with server-authoritative amounts.
- Reviews for delivered orders.
- Role-specific dashboards with analytics.
- Bechedaw Assistant: Gemini-powered, database-grounded AI chat with a safe fallback.
- Responsive UI with loading, empty, and error states.

## Test Credentials

| Role | Email | Password |
|---|---|---|
| Admin | `admin@bechedaw.com` | `Admin@123` |
| Buyer (User) | `buyer@bechedaw.com` | `User@123` |
| Seller (Approved) | `seller@bechedaw.com` | `Seller@123` |

## NPM Packages Used

### Client

- `@hookform/resolvers`
- `axios`
- `clsx`
- `framer-motion`
- `lucide-react`
- `next`
- `react`
- `react-dom`
- `react-hook-form`
- `recharts`
- `sonner`
- `tailwind-merge`
- `@types/node`
- `@types/react`
- `@types/react-dom`
- `autoprefixer`
- `postcss`
- `tailwindcss`
- `typescript`

### Server

- `@google/generative-ai`
- `bcryptjs`
- `better-auth`
- `cookie-parser`
- `cors`
- `dotenv`
- `express`
- `helmet`
- `jsonwebtoken`
- `mongodb`
- `mongoose`
- `morgan`
- `stripe`
- `@types/bcryptjs`
- `@types/cookie-parser`
- `@types/cors`
- `@types/express`
- `@types/jsonwebtoken`
- `@types/morgan`
- `@types/node`
- `tsx`
- `typescript`
