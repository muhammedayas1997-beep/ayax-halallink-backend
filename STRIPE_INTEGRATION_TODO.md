# Stripe Integration Todo

This file is the single source of truth for remaining Stripe Checkout setup and configuration steps.

## Values to Replace

The following values are placeholders or dynamic/derived values that should be reviewed or replaced with real production/Dashboard values before going live.

**Files containing placeholders:**
- [routes/stripe.js](routes/stripe.js)

| Field | Current Value | What to Set |
|-------|--------------|-------------|
| line_items[].price / price_data | Inline `price_data` (no `price: "price_..."` ID) | Optionally replace inline `price_data` with your actual Stripe Price IDs (`price_...`) from the Dashboard (https://dashboard.stripe.com/prices) or API if using pre-created catalog prices. |
| success_url | `${FRONTEND_URL}/live.html?checkout=success&session_id={CHECKOUT_SESSION_ID}` | Confirm `FRONTEND_URL` points to your live success page URL and keep the `{CHECKOUT_SESSION_ID}` template. |
| cancel_url | `${FRONTEND_URL}/live.html?checkout=cancel` | Confirm `FRONTEND_URL` points to your live cancel/return page URL. |

## Configured Parameters

These parameters were configured in Checkout Studio and added to the Checkout Session creation call.

**Files containing these parameters:**
- [routes/stripe.js](routes/stripe.js)

| Parameter | Value |
|-----------|-------|
| ui_mode | `"hosted_page"` (check `stripe` SDK version in `package.json`; use `"hosted"` if `< 21.0.0`) |
| billing_address_collection | `"auto"` |
| phone_number_collection | `{ enabled: true }` |
| automatic_tax | `{ enabled: false }` |
| allow_promotion_codes | `true` |
| payment_method_collection | `"always"` |
| submit_type | `"auto"` |
| saved_payment_method_options | `{ payment_method_save: "enabled" }` |
| integration_identifier | `"hosted_web_0001"` |
| origin_context | `"web"` |

## Setup and Next Steps

### Environment Variables & Dependencies
- Install dependencies in your backend: `npm install stripe` (and Stripe CLI via `npm install -g @stripe/cli`).
- Set server-only environment variables in your backend `.env` / Render environment (do not prefix server secrets with `VITE_`, and keep `STRIPE_SECRET_KEY` out of frontend code):
  - `STRIPE_SECRET_KEY`
  - `STRIPE_WEBHOOK_SECRET`
  - `FRONTEND_URL`
- If exposing a publishable key to a Vite frontend, use `VITE_STRIPE_PUBLISHABLE_KEY` (`pk_test_...` / `pk_live_...`).

### Project Structure
- `routes/stripe.js` — Checkout Session creation, webhook fulfillment, Connect, and invoicing routes.
- `STRIPE_INTEGRATION_TODO.md` — Single source of truth for remaining Stripe setup steps.

### How the Integration Works
1. Frontend requests a Checkout Session from `/api/stripe/create-checkout-session` with the selected point pack, currency, and user info.
2. Backend creates a Stripe Checkout Session and returns `session.url` so the user is redirected to Stripe-hosted Checkout.
3. Stripe sends `checkout.session.completed` to `/api/stripe/webhook`; after signature verification and idempotency checks, the backend credits `points_balance` in PostgreSQL.

### Testing Cards & Test Modes
- Use `sk_test_...` and `pk_test_...` keys in test mode.
- Use Stripe's official test card numbers (such as `4242 4242 4242 4242`) during Checkout testing.
- Forward webhook events locally with `stripe listen --forward-to http://localhost:5000/api/stripe/webhook` and verify `checkout.session.completed` credits points once.

### Next Steps
- Verify your installed `stripe` version in `package.json` (`>= 21.0.0` uses `"hosted_page"`; `< 21.0.0` uses `"hosted"`).
- Rotate any test keys that were shared in chat in your Stripe Dashboard.
- Confirm fulfillment, order/point ledger recording, and refund handling in PostgreSQL before switching to live keys.

### Resources
- Stripe Support: https://support.stripe.com
- Stripe MCP Docs: https://docs.stripe.com/mcp
