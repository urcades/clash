# Cosmetics viewer (experimental, not in the game)

Open `game/cosmetics/index.html` straight from disk in a browser. It shows the
game's default body (both forms) and its four armour suits, exported by
`cargo run --release -p duel --example cosmetics_dump` (then wrapped as
`body.js`), with hair, beards, brows, skin tones, eye colours and cloth over
armour laid on in the same 20 mm voxel grid. Drag to turn, scroll to zoom.
`window.Cos.only({...})` and `window.Cos.view(yaw, pitch, zoom, targetY)` drive it.

## Items and materials (round 8)

Each outfit is split into items with a material per voxel; see ITEMS.md. `items.json` is the exported catalogue.
