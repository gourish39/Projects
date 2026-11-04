# Tankwise

A Flutter app (Android and iOS, plus a web build) for tracking fuel and car costs, with AI features powered by Claude. It covers the core features of apps like Fuelio, adds AI on top, and has its own name and design.

## Features

**Tracking**
- Multiple vehicles, each with its own units (km or mi; L, US/UK gal or kWh). Supports bi-fuel cars (e.g. petrol + LPG) and the following fuels: petrol, diesel, LPG, CNG, ethanol, electric and hybrid.
- Fill-up log. Enter any two of volume, price per unit and total, and the app calculates the third. Each fill-up can be marked full or partial, and as "missed previous".
- Fuel economy uses the **full-tank method**. Partial fills carry over into the next full fill. A missed fill-up breaks the chain so you never get a false figure. Economy is shown in L/100km or MPG.
- Other costs in 11 categories: service, repair, tyres, insurance, tax, parking, tolls, car wash, fines, accessories and other.
- Reminders by date and/or odometer, optionally repeating. Odometer-based reminders get an estimated due date from your average daily distance.
- Trip log with an estimated cost per trip, based on your average economy and your last fuel price. Trips are tagged Business or Personal.
- Stats: totals, cost per km/mi, best and worst tank, average price, an economy chart, a monthly costs chart (fuel vs other), and a breakdown by category.
- Local insights that work offline with no API calls: economy drops, paying above your usual price, fill-ups bigger than the tank, and a monthly forecast.
- CSV export, plus a JSON backup and restore (share the file to Drive, Dropbox or email).

**AI (Claude)**
| Feature | How it works |
|---|---|
| Receipt scanning | You take or pick a photo. The image goes to Claude, which returns structured output (a fixed JSON schema), and the app opens a pre-filled fill-up or cost form. |
| Natural-language entry | You type or dictate something like "Filled 42 L at 1.65 at Shell, odo 48,210" or "oil change 89 yesterday". Claude returns a fill-up, cost, reminder or trip, which opens in a pre-filled form. Relative dates are resolved, and Claude computes the missing price or total. |
| Assistant chat | Your data (stats, fill-ups, economy per tank, costs, reminders, trips) goes into a cached system prompt. Ask things like "Why was my last tank worse?" or "What would 400 km cost?" |
| AI analysis | One pass over the whole log returns 3–6 insights backed by your data, plus forecasts for next month's cost, the yearly cost and the next service. |

AI never saves anything on its own. Every AI result opens in a form for you to review first.

## Run it

```bash
flutter pub get
flutter run            # Android device/emulator or iOS simulator
flutter test           # 13 tests: calculations, API request shape, UI smoke tests
```

To use the AI features, open **Settings**, paste an Anthropic API key (from console.anthropic.com) and save. The key is kept in secure storage on the device. The default model is `claude-opus-5-5`, and you can change it in Settings.

## Code map

```
lib/
  models.dart            Vehicle, FillUp, CostEntry, Reminder, Trip (JSON)
  calc.dart              full-tank economy, stats, reminders, local insights, trip cost
  store.dart             AppState (ChangeNotifier) + persistence + sample data
  export.dart            CSV export
  ai/claude_client.dart  Messages API over HTTP: headers, retries, refusals, JSON-schema output
  ai/ai_service.dart     receipt scan, text parsing, chat, insights (prompts + schemas)
  ui/                    home, history, stats, assistant, forms, quick add, settings
```

## Notes and next steps

- **API key on the device.** This is fine for personal use. Before distributing the app, put a small backend in front of the API so the key isn't shipped inside the app.
- **Not built yet:** GPS trip recording (geolocator plus a background service), push notifications for reminders (flutter_local_notifications), a gas-station and price map (needs a price data source), home-screen widgets, and cloud sync.
