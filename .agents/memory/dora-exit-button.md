---
name: Mini Dora Exit Button
description: Floating exit button shown globally when Mini Dora mode is active
---

## Positioning (fixed, bottom-right)
- Tortoise AI: bottom 96px
- Love Letter 💌: bottom 168px
- Exit Button: bottom 234px (DoraExitButton.tsx)

## Behavior
- Single tap → shows inline confirm dialog ("Exit 🦆" / "Stay ♥️")
- Exit: calls deactivateDora(), restores normal theme from localStorage, dispatches 'dora-deactivated' event
- Rendered in AppRoutes (App.tsx) alongside DoraLoveLetter, only shown when doraActive && !hideNav

**Why:** Floating stack keeps all Dora controls together; confirm prevents accidental exit.
