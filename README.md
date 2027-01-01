# Card Shuffle Visualizer

Shuffle a deck of 52 cards, then keep shuffling and see how many cards land back in their original spots.

[Click to open the simulator ✨](https://dang-good-apps.github.io/card-shuffle-visualizer/)

## How it works

1. Press **SHUFFLE!** to deal the original shuffle.
2. Press it again to reshuffle. Cards that match their original position glow gold.
3. Older shuffles turn into rows of dots: black for no match, glowing for a match. Up to 12 are shown, as many as fit on your screen.
4. The shuffle with the most matches so far stays at the bottom, marked with 🥇.

In a hurry? Press **super shuffle** to run through shuffles as fast as your browser can, and press **stop** to end it.

## Run it locally

You need [Node.js](https://nodejs.org) installed. There are no other dependencies.

```sh
git clone https://github.com/dang-good-apps/card-shuffle-visualizer.git
cd card-shuffle-visualizer
npm start
```

Then open http://localhost:3000.

To use a different port:

```sh
PORT=4000 npm start
```

Press `Ctrl+C` in the terminal to stop the app.
