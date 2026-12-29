# Eldoria 3D-Weltkarte

Webbasierte 3D-Karte zu **Eldoria Warlords** (Android-Strategiespiel):
Die prozeduralen Karten des Spiels werden als nahtlose, plastische 3D-Landschaft
(WebGL / Three.js) gerendert – mit Gebirgen, Wäldern, Steilküsten, bewegtem Wasser,
Wolken, Glut-Zonen und detailierten Städten, Minen und Brücken.

Zielplattform: **Android-Tablet im Browser, 60 FPS** (Mali-GPU), läuft aber auch am Desktop.

## Start

```bash
npm install
npm run dev        # http://localhost:5180  (Vite, --host für Zugriff vom Tablet)
npm run build      # Produktionsbuild nach dist/
npm run preview    # Build lokal ansehen
npm test           # Mapgen-, Struktur-, Szenen- und Shader-Tests (ohne Browser)
```

## CI & GitHub Pages

Bei jedem Push führt GitHub Actions (`.github/workflows/build.yml`) `npm ci`, `npm test`
und `npm run build` aus; `dist/` liegt 14 Tage als Artefakt bereit. Pushes auf `main`
werden zusätzlich automatisch auf GitHub Pages veröffentlicht:

**https://herbertkickelt.github.io/eldoria-web/**

## Steuerung

| Eingabe | Wirkung |
|---|---|
| Ein Finger / Rechtsklick oder Shift+Ziehen (Maus) | Kamera schwenken |
| Zwei Finger | Zoom & Drehen |
| Linksklick ziehen (Maus) / Mausrad | Drehen / Zoom |
| Tippen / Klicken | Objekt untersuchen (Tooltip) |
| ☰ | Szenario, Seed und Grafik wählen |

## Was gerendert wird

- **Terrain** (`src/gfx/terrain.js`): Das Hex-Raster ist *nur Datengrundlage*. Ein
  kontinuierliches Höhenfeld wird per IDW-Kernel aus den Hex-Zentren interpoliert,
  mit Ridged-Noise für Grate, bilateraler Glättung (Steilküsten bleiben scharf),
  Fels an Steilhängen, Schneegrenze, Strand und abgedunkeltem Seegrund. Die Karte
  fällt am Rand als Insel in einen Ozean ab.
- **Wasser** (`water.js`): Shader-Plane mit analytischen Wellen, Fresnel,
  Sonnenglitzer, Tiefenfärbung und animiertem Küstenschaum. Das Terrain-Höhenfeld
  wird als HalfFloat-Textur gelesen; unter Land wird verworfen (`discard`).
- **Atmosphäre** (`sky.js`): Himmelskuppel mit Sonnen-Glow, Sonne als Sprite,
  additive Lichtstrahlen, driftende Wolken als instanzierte Zylinder-Billboards
  (1 Draw-Call), Glut-Partikel über den Glut-Zonen der Karte.
- **Bauten** (`structures.js`): Städte mit Mauern, Zinnen, Türmen, Toren,
  Walmdach-/Giebeldächern, Marktplatz; Minen je Ressource (Goldmine, Sägewerk,
  Erzschacht, Kristallhöhle, Edelsteinkluft, Ätherquelle); Burgen, Brücken,
  Hüter, Schreine, Windmühle (drehendes Rad), Bank, Truhe, Artefakt, Reliquie.
  Statische Teile werden pro Material verschmolzen (`bakeGroup`), animierte Teile
  (Fahnen, Räder, Kristalle, Flammen) bleiben separat.
- **Straßen**: Bänder entlang der Hex-Kanten, dem Gelände folgend; über Wasser
  liegen Brücken.

## Struktur

```
src/
  core/     hexmath.js (odd-r flat-top), rng.js (FNV-1a, mulberry32, Value-Noise),
            mapgen.js (prozedurale Welt aus Szenario + Seed)
  gfx/      terrain.js, water.js, sky.js, structures.js, world.js
  data/     content.json – Basis + 5 Content-Packs (14 Fraktionen, 27 Szenarien)
  controls.js, main.js, style.css
scripts/    Tests und Kalibrierung (ohne Browser lauffähig)
```

Die Karten entstehen deterministisch aus `Seed + Szenario` (wie im Spiel);
Szenarien, Fraktionen, Spielerfarben und Objekte stammen aus `content.json`.

## Performance

- Ein Draw-Call pro Material für alle statischen Bauten, Wälder/Felsen als
  `InstancedMesh`, Wolken als ein instanziertes Mesh.
- Adaptive Pixel-Ratio: Sinkt die Framerate unter ~52 FPS, wird die
  Auflösung schrittweise reduziert (bis 0.9×), über 58 FPS wieder angehoben.
- Qualitätsstufe *Mittel*: weniger Wolken, Glut und Bäume, kleinere Schattenkarte.
