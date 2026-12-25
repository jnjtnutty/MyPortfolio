# MyPin

Personal project, 2026

## Card text

An Android prototype for a private diary of places. Filter saved places by category and the map follows; tap one and it flies to the pin.

## Detail text

### The situation

Favorite places end up scattered across chats, screenshots and map apps. MyPin explores keeping them in one private diary. This is an early prototype that uses demo places in San Francisco.

### What I built

- A sign-in screen and a map screen in Jetpack Compose, based on Figma designs.
- A map with a pin for each place, category filters the map follows, a button that finds your location, and a list that moves the map to the place you tap.
- Separate domain, data and presentation layers, so the demo places can later be replaced by a real service.
- An AI-assisted workflow: a coding agent wrote both screens from Jira tickets and opened them as pull requests, and the map's bugs were later fixed with Claude Code.

### See it work

The walkthrough opens the app, finds the current location, filters places by category, and moves between pins. The location, places, ratings and distances are demo data. Map data is from OpenStreetMap.

### Built with

Kotlin, Jetpack Compose, MapLibre, OpenFreeMap, Koin, Coroutines, MVVM and Clean Architecture

[Open the project](https://github.com/jnjtnutty/MyPin)
